import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { newReportChart, pmComplianceChange, type Role } from "@hum/session";
import type { Receipt } from "@hum/sync";
import { columnName } from "../src/audit-columns.ts";
import { runPmSweep } from "../src/pms.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const ZONE = "Pacific/Kiritimati";
const HOUR = 3_600_000;
const date = (n: number) => new Date(Date.UTC(2025, 9, 1 + n, 12) - 14 * HOUR);
const on = (n: number) =>
  new Date(Date.UTC(2025, 9, 1 + n)).toISOString().slice(0, 10);
const HORIZON = new Date("2026-01-01T00:00:00.000Z");

const OUTCOMES = [
  "on_time",
  "early",
  "late",
  "overdue",
  "skipped",
  "paused",
  "switched_off",
] as const;

let h: SyncHarness;
let site: string;
let line: string;
let clock = date(0);

type Who = Role | "Outsider";
const people = new Map<Who, { id: string; token: string }>();
const MEMBERS: [Who, Role[]][] = [
  ["Admin", ["Admin", "Planner"]],
  ["Manager", ["Manager"]],
  ["Planner", ["Planner"]],
  ["Supervisor", ["Supervisor"]],
  ["Team lead", ["Team lead"]],
  ["Technician", ["Technician"]],
  ["Viewer", ["Viewer"]],
  ["Requester", ["Requester"]],
];
const person = (who: Who) => people.get(who)?.id ?? "";

// biome-ignore lint/suspicious/noExplicitAny: the helper reads several response shapes
type Answer = Record<string, any>;

async function madeOn(at: Date) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    for (const sql of [
      "UPDATE asset_event SET created_at = $1 WHERE created_at > $2",
      "UPDATE pm_version SET created_at = $1 WHERE created_at > $2",
      "UPDATE pm SET switched_off_at = $1 WHERE switched_off_at > $2",
      "UPDATE pm_cycle_outcome SET created_at = $1 WHERE created_at > $2",
      "UPDATE work_order_event SET created_at = $1 WHERE created_at > $2",
      "UPDATE pm_cycle_outcome SET switched_off_at = $1 WHERE switched_off_at > $2",
      `UPDATE audit_entry SET created_at = $1,
         after_value = CASE WHEN (after_value->>'switched_off_at')::timestamptz > $2
           THEN jsonb_set(after_value, '{switched_off_at}', to_jsonb($1::timestamptz))
           ELSE after_value END
       WHERE created_at > $2 AND table_name IN ('pm', 'pm_cycle_outcome')`,
    ])
      await client.query(sql, [at, HORIZON]);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

async function call(who: Who, method: string, path: string, body?: unknown) {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await res.json()) as Answer;
  if (method !== "GET") await madeOn(clock);
  return { status: res.status, data };
}

async function api(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<Answer> {
  const res = await call(who, method, path, body);
  assert.equal(
    res.status,
    status,
    `${method} ${path} ${JSON.stringify(res.data)}`,
  );
  return res.data;
}

const target = (at = site) => `/api/sites/${at}/pm-compliance-target`;
const pmPath = (id: string) => `/api/sites/${site}/pms/${id}`;
const routePath = (id: string) => `/api/sites/${site}/routes/${id}`;

function query(params: Record<string, string | number> = {}) {
  const q = new URLSearchParams(
    Object.entries(params).map(([k, v]): [string, string] => [k, String(v)]),
  ).toString();
  return q ? `?${q}` : "";
}

const summary = (
  params: Record<string, string | number> = {},
  who: Who = "Viewer",
) => api(who, "GET", `/api/sites/${site}/pm-compliance${query(params)}`);
const cyclesOf = async (
  params: Record<string, string | number> = {},
): Promise<Answer[]> =>
  (
    await api(
      "Viewer",
      "GET",
      `/api/sites/${site}/pm-compliance/cycles${query(params)}`,
    )
  ).cycles;
async function oneCycle(params: Record<string, string | number> = {}) {
  const rows = await cyclesOf(params);
  assert.equal(rows.length, 1, JSON.stringify(params));
  return rows[0] as Answer;
}

const tally = (rows: Answer[]) =>
  Object.fromEntries(
    OUTCOMES.map((o) => [o, rows.filter((r) => r.outcome === o).length]),
  );

async function checked(params: Record<string, string | number> = {}) {
  const s = await summary(params);
  assert.deepEqual(tally(await cyclesOf(params)), s.site.counts);
  const periods: { due: number; on_time: number }[] = s.periods;
  assert.equal(
    periods.reduce((sum, row) => sum + row.due, 0),
    s.site.due,
  );
  assert.equal(
    periods.reduce((sum, row) => sum + row.on_time, 0),
    s.site.counts.on_time,
  );
  for (const o of OUTCOMES)
    assert.equal(
      (await cyclesOf({ ...params, outcome: o })).length,
      s.site.counts[o],
      o,
    );
  for (const row of s.crews)
    assert.deepEqual(
      tally(await cyclesOf({ ...params, crew: row.crew?.id ?? "none" })),
      row.counts,
    );
  for (const row of s.assets)
    assert.deepEqual(
      tally(await cyclesOf({ ...params, asset: row.asset.id })),
      row.counts,
    );
  for (const row of s.locations)
    assert.deepEqual(
      tally(
        await cyclesOf({ ...params, location: row.location?.id ?? "none" }),
      ),
      row.counts,
    );
  for (const row of s.plans)
    assert.deepEqual(
      tally(await cyclesOf({ ...params, plan: row.plan.id })),
      row.counts,
    );
  for (const rows of [s.locations, s.plans])
    assert.equal(
      rows.reduce((sum: number, row: Answer) => sum + row.due, 0),
      s.site.due,
    );
  assert.equal(s.assets_with_cycles, s.assets.length);
  return s;
}

async function newSite(name: string, zone = ZONE) {
  site = (await h.createSite(name, [], ["Viewer"], zone)).id;
  await noCloseOutRequired(h.appPool, site);
  line = await withActor(h.appPool, h.admin, async (tx) => {
    for (const [who, roles] of MEMBERS)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person(who),
        roles,
      });
    return (
      await createRecord(tx, "location", { site_id: site, name: "Line 3" })
    ).id as string;
  });
  return site;
}

const makeAsset = (name: string, location = line) =>
  withActor(
    h.appPool,
    h.admin,
    async (tx): Promise<Answer> =>
      createRecord(tx, "asset", { site_id: site, location_id: location, name }),
  );

const makeCrew = (name: string) =>
  withActor(
    h.appPool,
    h.admin,
    async (tx): Promise<Answer> =>
      createRecord(tx, "site_crew", { site_id: site, name }),
  );

async function makePm(asset: Answer, over: Answer = {}): Promise<string> {
  const made = await api(
    "Planner",
    "POST",
    `/api/sites/${site}/pms`,
    {
      asset_id: asset.id,
      title: "Inspect seals",
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
      ...over,
    },
    201,
  );
  return made.pm.id;
}

async function makeRoute(stops: Answer[], over: Answer = {}) {
  const made = await api(
    "Planner",
    "POST",
    `/api/sites/${site}/routes`,
    {
      location_id: line,
      title: "Line 3 round",
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
      checkpoints: stops.map((s) => ({ asset_id: s.id })),
      ...over,
    },
    201,
  );
  return made.pm.id as string;
}

async function orderOf(pm: string): Promise<string> {
  const { open_work_order } = await api("Viewer", "GET", pmPath(pm));
  assert.ok(open_work_order?.id, "the PM has an open work order");
  return open_work_order.id;
}

/** What the PM's own record says of its open order. */
const lateOf = async (pm: string) =>
  (await api("Viewer", "GET", pmPath(pm))).open_work_order.late;

async function sweep(day: number) {
  clock = date(day);
  await runPmSweep(h.appPool, clock);
  await madeOn(clock);
}

async function setState(asset: Answer, from: string, to: string, day: number) {
  clock = date(day);
  await api("Planner", "POST", `/api/assets/${asset.id}/state`, { from, to });
}

const move = (
  order: string,
  kind: string,
  from: string,
  who: Who = "Planner",
) => api(who, "POST", `/api/work-orders/${order}/${kind}`, { from });

async function started(order: string) {
  await api("Planner", "PATCH", `/api/work-orders/${order}`, {
    lead_id: person("Technician"),
    assignee_ids: [],
  });
  await move(order, "plan", "approved");
  await readyToSchedule(h.appPool, person("Planner"), order);
  await move(order, "schedule", "planned");
  await move(order, "start", "scheduled", "Technician");
}

async function complete(order: string, day: number) {
  clock = date(day);
  await started(order);
  await move(order, "complete", "in_progress", "Technician");
}

async function decideStop(
  order: string,
  asset: Answer,
  day: number,
  skipped?: string,
) {
  const { checkpoints } = await api(
    "Viewer",
    "GET",
    `/api/work-orders/${order}/checklist`,
  );
  const checkpoint = checkpoints.find((c: Answer) => c.asset_id === asset.id);
  const { receipts } = await api("Technician", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        base: {},
        site_id: site,
        table: "checkpoint_result",
        record_id: randomUUID(),
        op: "create",
        made_at: date(day).toISOString(),
        fields: {
          work_order_id: order,
          checkpoint_id: checkpoint.id,
          status: skipped ? "skipped" : "done",
          ...(skipped && { reason: skipped }),
          recorded_at: date(day).toISOString(),
        },
      },
    ],
  });
  assert.equal((receipts as Receipt[])[0]?.outcome, "applied");
}

async function skip(pm: string, day: number, reason: string, because?: string) {
  clock = date(day);
  await api("Team lead", "POST", `${pmPath(pm)}/skip`, {
    kind: "skip",
    cycle_index: 1,
    reason,
    ...(because && { because }),
  });
}

async function switchOff(pm: string, who: Who, reason: string, day: number) {
  clock = date(day);
  await api(who, "POST", `${pmPath(pm)}/switch-off`, { reason });
}

async function switchOn(pm: string, who: Who, day: number) {
  clock = date(day);
  await api(who, "POST", `${pmPath(pm)}/switch-on`);
}

const rowsOf = (cycles: Answer[]) =>
  cycles.map((c) => [c.asset.name, c.due_on, c.outcome]);

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  for (const [who] of [...MEMBERS, ["Outsider", []] as [Who, Role[]]]) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

it("rule 1: an open order past its window is due and late once, fixed and floating; a fixed PM's later due points are overdue; completing it does not count it again", async () => {
  await newSite("Example Bottling 1");
  clock = date(6);
  const filler = await makeAsset("Filler F-1");
  const capper = await makeAsset("Capper C-2");
  const fixed = await makePm(filler, { mode: "fixed" });
  const floating = await makePm(capper, {
    title: "Check torque",
    mode: "floating",
  });
  const fixedOrder = await orderOf(fixed);
  const floatingOrder = await orderOf(floating);

  clock = date(11);
  assert.deepEqual(await cyclesOf(), [], "inside its window: not due yet");
  for (const pm of [fixed, floating]) assert.equal(await lateOf(pm), false);

  clock = date(12);
  for (const pm of [fixed, floating]) assert.equal(await lateOf(pm), true);
  let s = await checked();
  assert.equal(s.site.counts.late, 2);
  assert.equal(s.site.due, 2);
  for (const c of await cyclesOf())
    assert.deepEqual(
      [
        c.due_on,
        c.on,
        c.still_open,
        c.window_closed_on,
        c.days_after_window,
        c.done_on,
      ],
      [on(10), on(10), true, on(11), 1, null],
    );

  await sweep(31);
  s = await checked();
  assert.deepEqual(
    [s.site.counts.late, s.site.counts.overdue, s.site.due, s.site.rate],
    [2, 2, 4, 0],
  );
  assert.deepEqual(rowsOf(await cyclesOf({ asset: capper.id })), [
    ["Capper C-2", on(10), "late"],
  ]);
  assert.deepEqual(rowsOf(await cyclesOf({ asset: filler.id })), [
    ["Filler F-1", on(30), "overdue"],
    ["Filler F-1", on(20), "overdue"],
    ["Filler F-1", on(10), "late"],
  ]);
  const open = await oneCycle({ asset: filler.id, outcome: "late" });
  assert.equal(open.days_after_window, 20);
  assert.equal(open.work_order.id, fixedOrder);

  await complete(fixedOrder, 32);
  await complete(floatingOrder, 32);
  s = await checked();
  assert.deepEqual(
    [s.site.counts.late, s.site.counts.overdue, s.site.due],
    [2, 2, 4],
    "the completed cycles count once",
  );
  const done = await oneCycle({ asset: filler.id, outcome: "late" });
  assert.deepEqual(
    [done.still_open, done.done_on, done.days_after_window, done.work_order.id],
    [false, on(32), 21, fixedOrder],
  );
});

it("rule 2: a late cycle stays late when its asset goes out of service; skipped as not in service it is paused and leaves the number; an empty range judges nothing", async () => {
  await newSite("Example Bottling 2");
  await api("Admin", "PUT", target(), { target_percent: 90 });
  clock = date(6);
  const mixer = await makeAsset("Mixer M-3");
  const pm = await makePm(mixer);
  clock = date(12);
  assert.equal((await checked()).site.counts.late, 1);
  await setState(mixer, "in_service", "out_of_service", 13);
  let s = await checked();
  assert.deepEqual([s.site.counts.late, s.site.due], [1, 1]);
  assert.equal(s.site.state, "below_target");

  await skip(pm, 13, "Mixer is off the line", "asset_not_in_service");
  s = await checked();
  assert.deepEqual(
    [s.site.due, s.site.left_out, s.site.counts.paused, s.site.rate],
    [0, 1, 1, null],
  );
  assert.deepEqual(
    [s.site.state, s.site.target, s.site.more_on_time_needed],
    ["no_data", 90, null],
  );
  assert.deepEqual(Object.values(s.site.shares), [
    null,
    null,
    null,
    null,
    null,
  ]);
  const paused = await oneCycle();
  assert.deepEqual(
    [paused.outcome, paused.reason, paused.by, paused.at],
    [
      "paused",
      "Mixer is off the line",
      { name: "Sample Team lead", role: "Team lead" },
      date(13).toISOString(),
    ],
  );

  s = await checked({ from: on(1), to: on(5) });
  assert.deepEqual(
    [s.site.due, s.site.left_out, s.site.rate, s.site.state, s.site.target],
    [0, 0, null, "no_data", 90],
  );
  assert.equal(s.definition.target, "Target: at least 90%.");
  assert.deepEqual([s.crews, s.assets, s.assets_with_cycles], [[], [], 0]);
});

it("rule 3: route checkpoints count on their own asset by the day done, with the crew at due; a stop left out after the window is late, before it paused, also after a version is applied", async () => {
  await newSite("Example Bottling 3");
  const day = await makeCrew("Day crew");
  const night = await makeCrew("Night crew");
  const pump = await makeAsset("Feed pump");
  const gearbox = await makeAsset("Gearbox GB-12");
  const motor = await makeAsset("Drive motor");
  const fan = await makeAsset("Cooling fan");
  const valve = await makeAsset("Inlet valve");
  clock = date(6);
  const line3 = await makeRoute([pump, gearbox], {
    default_crew_id: day.id,
    mode: "fixed",
  });
  const boiler = await makeRoute([motor, fan, valve], {
    title: "Boiler round",
    default_crew_id: day.id,
  });
  const grease = await makePm(pump, {
    title: "Grease bearings",
    default_crew_id: night.id,
  });
  const lineOrder = await orderOf(line3);
  const boilerOrder = await orderOf(boiler);
  assert.equal(await lateOf(boiler), false);

  await setState(fan, "in_service", "out_of_service", 8);
  clock = date(8);
  await started(lineOrder);
  await decideStop(lineOrder, pump, 9);
  await complete(await orderOf(grease), 10);
  await decideStop(lineOrder, gearbox, 13);
  clock = date(13);
  await move(lineOrder, "complete", "in_progress", "Technician");
  await setState(valve, "in_service", "out_of_service", 13);

  clock = date(14);
  assert.equal(await lateOf(boiler), true, "the report's still-open late row");
  const { pm: before } = await api("Viewer", "GET", routePath(line3));
  await api("Planner", "PATCH", routePath(line3), {
    version: before.version,
    default_crew_id: night.id,
  });

  const expected = [
    ["Gearbox GB-12", "Line 3 round", "Day crew", "late", on(13), false],
    ["Feed pump", "Line 3 round", "Day crew", "on_time", on(9), false],
    ["Feed pump", "Grease bearings", "Night crew", "on_time", on(10), false],
    ["Cooling fan", "Boiler round", "Day crew", "paused", null, true],
    ["Drive motor", "Boiler round", "Day crew", "late", null, true],
    ["Inlet valve", "Boiler round", "Day crew", "late", null, true],
  ];
  const shown = async () =>
    (await cyclesOf())
      .map((c) => [
        c.asset.name,
        c.pm.name,
        c.crew?.name ?? null,
        c.outcome,
        c.done_on,
        c.still_open,
      ])
      .sort((a, b) => `${a[1]}${a[0]}`.localeCompare(`${b[1]}${b[0]}`));
  const sorted = (rows: unknown[][]) =>
    [...rows].sort((a, b) => `${a[1]}${a[0]}`.localeCompare(`${b[1]}${b[0]}`));
  assert.deepEqual(await shown(), sorted(expected));

  const s = await checked();
  assert.deepEqual(
    [s.site.counts.on_time, s.site.counts.late, s.site.left_out, s.site.rate],
    [2, 3, 1, 40],
  );
  const pumpRow = s.assets.find((a: Answer) => a.asset.id === pump.id);
  const { location: pumpLocation, ...pumpAsset } = pumpRow.asset;
  assert.deepEqual([pumpLocation.id, pumpLocation.name], [line, "Line 3"]);
  assert.deepEqual(
    [pumpAsset, pumpRow.due, pumpRow.counts.on_time],
    [{ id: pump.id, name: "Feed pump", code: pump.code }, 2, 2],
  );
  assert.deepEqual(
    s.crews.map((c: Answer) => [c.crew?.name, c.due, c.rate]),
    [
      ["Day crew", 4, 25],
      ["Night crew", 1, 100],
    ],
  );
  const late = await oneCycle({ asset: gearbox.id });
  assert.deepEqual(
    [late.window_closed_on, late.days_after_window],
    [on(11), 2],
  );

  const checkpointIds = async () =>
    (
      await h.pool.query(
        "SELECT id FROM work_order_checkpoint WHERE work_order_id=$1 AND deleted_at IS NULL ORDER BY id",
        [boilerOrder],
      )
    ).rows.map((r) => r.id);
  const was = await checkpointIds();
  const { pm: boilerNow } = await api("Viewer", "GET", routePath(boiler));
  const edited = await api("Planner", "PATCH", routePath(boiler), {
    version: boilerNow.version,
    title: "Boiler room round",
  });
  await api("Planner", "POST", `${pmPath(boiler)}/apply`, {
    pm_version: edited.version.number,
    work_order_id: boilerOrder,
  });
  const now = await checkpointIds();
  assert.equal(now.length, 3);
  assert.ok(
    now.every((id) => !was.includes(id)),
    "the stops were recreated",
  );
  assert.deepEqual(
    await shown(),
    sorted(
      expected.map((r) =>
        r[1] === "Boiler round"
          ? [r[0], "Boiler room round", ...r.slice(2)]
          : r,
      ),
    ),
  );

  await setState(motor, "in_service", "out_of_service", 15);
  clock = date(16);
  assert.deepEqual(
    (await shown()).filter((r) => r[1] === "Boiler room round"),
    sorted(
      [motor, fan, valve].map((a) => [
        a.name,
        "Boiler room round",
        "Day crew",
        "paused",
        null,
        false,
      ]),
    ),
  );
  const after = await checked();
  assert.deepEqual(
    [after.site.counts.late, after.site.left_out],
    [s.site.counts.late - 2, s.site.left_out + 2],
  );
});

it("#1261: traces a route's early, late, skipped and overdue checkpoints by location and PM, with the target only on the whole site", async () => {
  await newSite("Example Bottling 11");
  const bay = await withActor(
    h.appPool,
    h.admin,
    async (tx): Promise<Answer> =>
      createRecord(tx, "location", {
        site_id: site,
        parent_id: line,
        name: "Filler bay",
      }),
  );
  await api("Admin", "PUT", target(), { target_percent: 90 });
  const fan = await makeAsset("Cooling fan");
  const pump = await makeAsset("Feed pump");
  const motor = await makeAsset("Drive motor", bay.id);
  clock = date(6);
  const route = await makeRoute([pump, fan, motor], { mode: "fixed" });
  const grease = await makePm(pump, {
    title: "Grease bearings",
    mode: "floating",
  });
  const order = await orderOf(route);
  clock = date(7);
  await started(order);
  await decideStop(order, pump, 7);
  await decideStop(order, fan, 8, "Guard locked");
  await decideStop(order, motor, 13);
  await sweep(21);

  const evidence = async () =>
    (await cyclesOf({ plan: route })).map((c) => [
      c.asset.name,
      c.asset.location.name,
      c.due_on,
      c.outcome,
      c.done_on,
      c.reason,
      c.by?.name ?? null,
    ]);
  const expected = [
    ["Cooling fan", "Line 3", on(20), "overdue", null, null, null],
    ["Drive motor", "Filler bay", on(20), "overdue", null, null, null],
    ["Feed pump", "Line 3", on(20), "overdue", null, null, null],
    [
      "Cooling fan",
      "Line 3",
      on(10),
      "skipped",
      null,
      "Guard locked",
      "Sample Technician",
    ],
    ["Drive motor", "Filler bay", on(10), "late", on(13), null, null],
    ["Feed pump", "Line 3", on(10), "early", on(7), null, null],
  ];
  assert.deepEqual(await evidence(), expected);

  const s = await checked();
  assert.deepEqual([s.site.target, s.site.state], [90, "below_target"]);
  assert.deepEqual(
    s.locations.map((r: Answer) => [r.location.id, r.location.name, r.due]),
    [
      [bay.id, "Filler bay", 2],
      [line, "Line 3", 5],
    ],
  );
  assert.deepEqual(
    s.plans.map((r: Answer) => [r.plan.id, r.plan.name, r.due]),
    [
      [grease, "Grease bearings", 1],
      [route, "Line 3 round", 6],
    ],
  );
  for (const row of [...s.locations, ...s.plans])
    assert.deepEqual(["target" in row, "state" in row], [false, false]);

  const late = await oneCycle({
    location: bay.id,
    plan: route,
    outcome: "late",
  });
  assert.deepEqual([late.asset.id, late.pm.kind], [motor.id, "route"]);
  assert.deepEqual(await cyclesOf({ location: bay.id, plan: grease }), []);

  const targetSaid = async (params: Record<string, string>) =>
    (
      await api(
        "Viewer",
        "GET",
        `/api/sites/${site}/pm-compliance/cycles${query(params)}`,
      )
    ).definition.target;
  assert.equal(await targetSaid({}), "Target: at least 90%.");
  const subsets: Record<string, string>[] = [
    { asset: pump.id },
    { crew: "none" },
    { location: bay.id },
    { plan: route },
  ];
  for (const params of subsets) assert.equal(await targetSaid(params), null);

  clock = date(22);
  await move(order, "complete", "in_progress", "Technician");
  assert.deepEqual(await evidence(), expected, "completing it keeps each stop");
  await checked();
});

async function finished(path: string): Promise<void> {
  for (let tries = 0; tries < 500; tries += 1) {
    const { state } = await api("Viewer", "GET", path);
    if (state === "ready") return;
    assert.ok(state === "running" || state === "preparing", state);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`${path} never finished`);
}

function complianceRun(filters: Record<string, string>) {
  const chart = newReportChart(randomUUID(), "pm_compliance");
  const id = randomUUID();
  return {
    path: `/api/sites/${site}/report-runs`,
    id,
    chart: chart.id,
    body: {
      id,
      source: {
        kind: "definition",
        name: "PM compliance",
        definition: {
          charts: [{ ...chart, filters: { ...chart.filters, ...filters } }],
        },
      },
    },
  };
}

async function exportedFiles(filters: Record<string, string>) {
  const { path, id, chart, body } = complianceRun(filters);
  await api("Viewer", "POST", path, body, 202);
  await finished(`${path}/${id}`);
  const fileOf = async (format: "summary_csv" | "detail_csv") => {
    const file = randomUUID();
    const files = `${path}/${id}/exports`;
    const asked = { id: file, format, handoff: "download", charts: [chart] };
    await api("Viewer", "POST", files, asked, 202);
    await finished(`${files}/${file}`);
    const res = await h.app.request(`${files}/${file}/file`, {
      headers: h.bearer(people.get("Viewer")?.token ?? ""),
    });
    assert.equal(res.status, 200);
    return (await res.text()).trimEnd().split("\r\n").slice(1);
  };
  return {
    summary: await fileOf("summary_csv"),
    detail: await fileOf("detail_csv"),
  };
}

it("exports the screen's own cycles and totals for a location and a PM, and only this site's to its readers", async () => {
  await newSite("Example Bottling 13");
  clock = date(6);
  const foreign = {
    location: line,
    plan: await makePm(await makeAsset("Elsewhere filler")),
  };

  await newSite("Example Bottling 14");
  await api("Admin", "PUT", target(), { target_percent: 90 });
  const bay = await withActor(
    h.appPool,
    h.admin,
    async (tx): Promise<Answer> =>
      createRecord(tx, "location", {
        site_id: site,
        parent_id: line,
        name: "Filler bay",
      }),
  );
  const pump = await makeAsset("Feed pump");
  const motor = await makeAsset("Drive motor", bay.id);
  await makeRoute([pump, motor], { mode: "fixed" });
  const grease = await makePm(pump, { title: "Grease bearings" });
  await complete(await orderOf(grease), 10);
  await sweep(21);

  const cases: [Record<string, string>, RegExp | null][] = [
    [{}, null],
    [{ location: line }, /"Location: Line 3"/],
    [{ location: bay.id }, /"Location: Filler bay"/],
    [{ location: "none" }, /"Location: No location"/],
    [{ plan: grease }, /"PM: \S+ Grease bearings"/],
    [
      { location: bay.id, plan: grease },
      /"PM: \S+ Grease bearings; Location: Filler bay"/,
    ],
  ];
  const counts: number[] = [];
  for (const [filters, named] of cases) {
    const said = JSON.stringify(filters);
    const screen = (await summary(filters)).site;
    const { summary: figures, detail } = await exportedFiles(filters);
    const records = screen.due + screen.left_out;
    counts.push(records);
    const [total = ""] = figures;
    assert.ok(
      total.includes(
        `"Total","${screen.rate ?? ""}","Percent","${records}","${screen.due}"`,
      ),
      `${said}: ${total}`,
    );
    assert.equal(/"At least 90%"/.test(total), named === null, said);
    if (named) assert.match(total, named);
    assert.equal(detail.length, records || 1, said);
    if (filters.plan && records > 0)
      assert.ok(detail.every((row) => row.includes("Grease bearings")));
    if (filters.location === bay.id && records > 0)
      assert.ok(detail.every((row) => row.includes("Drive motor")));
  }
  assert.deepEqual(counts, [5, 3, 2, 0, 1, 0]);

  for (const filters of [
    { location: foreign.location },
    { plan: foreign.plan },
  ] as Record<string, string>[]) {
    const { path, body } = complianceRun(filters);
    assert.deepEqual(await call("Viewer", "POST", path, body), {
      status: 409,
      data: { error: "record_not_here" },
    });
  }
  const { path, body } = complianceRun({ location: bay.id });
  for (const who of ["Requester", "Outsider"] as const)
    assert.deepEqual(await call(who, "POST", path, body), {
      status: 404,
      data: { error: "not_found" },
    });
});

it("#1731: compares with the earlier days only as far in as now, at the site's clock", async () => {
  await newSite("Example Bottling 13", "America/Chicago");
  const dallas = (local: string) => new Date(`${local}-06:00`);
  clock = new Date("2025-10-31T17:00:00.000Z");
  const pm = await makePm(await makeAsset("Filler F-13"), {
    interval_days: 30,
    start_on: "2025-10-31",
    mode: "fixed",
  });
  clock = dallas("2025-11-28T08:00:00");
  await runPmSweep(h.appPool, clock);
  await madeOn(clock);
  const order = await orderOf(pm);
  clock = dallas("2025-11-30T16:00:00");
  await started(order);
  await move(order, "complete", "in_progress", "Technician");

  const asked = {
    from: "2025-12-01",
    to: "2025-12-30",
    compare_from: "2025-11-01",
    compare_to: "2025-11-30",
  };
  const before = async (local: string) => {
    clock = dallas(local);
    const { due, on_time, until } = (await summary(asked)).comparison.previous;
    return { due, on_time, until };
  };
  assert.deepEqual(await before("2025-12-30T01:00:00"), {
    due: 0,
    on_time: 0,
    until: "2025-11-30T07:00:00.000Z",
  });
  assert.deepEqual(await before("2025-12-30T15:59:59.999"), {
    due: 0,
    on_time: 0,
    until: "2025-11-30T21:59:59.999Z",
  });
  assert.deepEqual(await before("2025-12-30T16:00:00"), {
    due: 1,
    on_time: 1,
    until: "2025-11-30T22:00:00.000Z",
  });

  // Finished offline at 16:00 and heard of two days on: it still happened then.
  await h.pool.query(
    "BEGIN; SET LOCAL session_replication_role = replica; " +
      "UPDATE work_order_event SET made_at = created_at, created_at = '2025-12-02T15:00:00Z' " +
      `WHERE work_order_id = '${order}' AND to_status = 'complete'; ` +
      "UPDATE pm_cycle_outcome SET created_at = '2025-12-02T15:00:00Z' " +
      `WHERE work_order_id = '${order}'; COMMIT`,
  );
  assert.equal((await before("2025-12-30T15:00:00")).due, 0);
  assert.equal((await before("2025-12-30T17:00:00")).due, 1);

  // Whole days once the period has ended, or beside a longer one.
  clock = dallas("2025-12-31T01:00:00");
  assert.partialDeepStrictEqual((await summary(asked)).comparison.previous, {
    due: 1,
    until: null,
  });
  assert.partialDeepStrictEqual(
    (await summary({ ...asked, to: "2025-12-31" })).comparison.previous,
    { due: 1, until: null },
  );
  // Without days asked for, the PM compliance report compares as it did.
  clock = dallas("2025-12-30T01:00:00");
  const { previous } = (await summary({ from: asked.from, to: asked.to }))
    .comparison;
  assert.equal(previous.due, 1);
  assert.equal("until" in previous, false);

  for (const [over, field, problem] of [
    [{ compare_to: "2025-12-01" }, "compare_to", "not_before_range"],
    [{ compare_from: "soon" }, "compare_from", "not_a_date"],
    [{ compare_from: "2025-12-01" }, "compare_from", "after_to"],
  ] as const) {
    const res = await call(
      "Viewer",
      "GET",
      `/api/sites/${site}/pm-compliance${query({ ...asked, ...over })}`,
    );
    assert.deepEqual(
      [res.status, res.data.field, res.data.problem],
      [400, field, problem],
    );
  }
});

it("#1731: records start no later than the first cycle counted, whenever its PM was entered", async () => {
  await newSite("Example Bottling 13");
  clock = date(6);
  const made = await makePm(await makeAsset("Filler F-13"));
  await complete(await orderOf(made), 6);
  await sweep(31);
  const range = { from: on(16), to: on(25) };
  assert.equal((await summary(range)).comparison.recorded_from, on(6));
  // Work done before the PM was entered in Hum, as an import records it.
  await h.pool.query(
    "BEGIN; SET LOCAL session_replication_role = replica; " +
      "UPDATE pm_cycle_outcome SET due_on = '2025-09-20', " +
      `ended_on = '2025-09-20' WHERE pm_id = '${made}'; COMMIT`,
  );
  const { comparison } = await summary(range);
  assert.equal(comparison.recorded_from, "2025-09-20");
});

it("#1260: compares a range with the same number of site days before it, from the same cycles, and says how far back records go", async () => {
  await newSite("Example Bottling 12");
  clock = date(6);
  await makePm(await makeAsset("Filler F-12"), { mode: "fixed" });
  const capped = await makePm(await makeAsset("Capper C-12"));
  await complete(await orderOf(capped), 10);
  await sweep(31);

  const range = { from: on(16), to: on(25) };
  const s = await checked(range);
  const { previous, trend, recorded_from } = s.comparison;
  assert.deepEqual(previous, {
    from: on(6),
    to: on(15),
    due: 2,
    on_time: 1,
    left_out: 0,
  });
  assert.equal(recorded_from, on(6));
  const earlier = await checked({ from: previous.from, to: previous.to });
  assert.deepEqual(
    [earlier.site.due, earlier.site.counts.on_time, earlier.site.left_out],
    [previous.due, previous.on_time, previous.left_out],
  );
  assert.ok(s.site.due > 0);
  assert.deepEqual(pmComplianceChange(s.site, s.comparison), {
    kind: "points",
    points: s.site.rate - 50,
  });

  for (const [steps, totals] of [
    [trend.current, s.site],
    [trend.previous, earlier.site],
  ]) {
    assert.equal(steps.length, 10);
    assert.equal(
      steps.reduce((sum: number, step: Answer) => sum + step.due, 0),
      totals.due,
    );
    for (const step of steps.filter((row: Answer) => row.due > 0))
      assert.equal(
        (await checked({ from: step.from, to: step.to })).site.due,
        step.due,
      );
  }

  const changeOver = async (from: number, to: number) => {
    const answer = await summary({ from: on(from), to: on(to) });
    return pmComplianceChange(answer.site, answer.comparison);
  };
  assert.deepEqual(await changeOver(10, 15), {
    kind: "partial_history",
    recorded_from: on(6),
  });
  assert.deepEqual(await changeOver(6, 9), {
    kind: "no_history",
    recorded_from: on(6),
  });
  assert.equal(
    (await summary({ from: "0101-01-01", to: on(31) })).comparison,
    undefined,
  );
});

it("rule 4: early and late are apart from on time, skipped and overdue are missed, paused is left out; crews lowest rate first, No crew a row, nothing due last; the target", async () => {
  await newSite("Example Bottling 4");
  const day = await makeCrew("Day crew");
  const night = await makeCrew("Night crew");
  const weekend = await makeCrew("Weekend crew");
  clock = date(5);
  const press = await makeAsset("Press P-4");
  const labeler = await makeAsset("Labeler L-5");
  const wrapper = await makeAsset("Wrapper W-6");
  const sealer = await makeAsset("Sealer S-7");
  const conveyor = await makeAsset("Conveyor K-8");
  const early = await makePm(press, { default_crew_id: day.id });
  const onTime = await makePm(labeler, { default_crew_id: night.id });
  const skipped = await makePm(wrapper);
  await makePm(sealer, { default_crew_id: day.id });
  await makePm(conveyor, { default_crew_id: weekend.id });
  await setState(conveyor, "in_service", "out_of_service", 5);
  await sweep(6);
  await complete(await orderOf(early), 7);
  await complete(await orderOf(onTime), 10);
  await skip(skipped, 10, "Line stopped for cleaning");
  await sweep(12);

  let s = await checked({ days: 7 });
  assert.deepEqual(s.site.counts, {
    on_time: 1,
    early: 1,
    late: 1,
    overdue: 0,
    skipped: 1,
    paused: 1,
    switched_off: 0,
  });
  assert.deepEqual(
    [s.site.due, s.site.left_out, s.site.rate, s.site.state],
    [4, 1, 25, "no_target_set"],
  );
  assert.deepEqual(s.site.shares, {
    on_time: 25,
    early: 25,
    late: 25,
    overdue: 0,
    skipped: 25,
  });
  assert.deepEqual(
    s.crews.map((c: Answer) => [c.crew?.name ?? null, c.due, c.rate]),
    [
      ["Day crew", 2, 0],
      [null, 1, 0],
      ["Night crew", 1, 100],
      ["Weekend crew", 0, null],
    ],
  );
  const missed = await oneCycle({ outcome: "skipped" });
  assert.deepEqual(
    [missed.reason, missed.by, missed.crew],
    [
      "Line stopped for cleaning",
      { name: "Sample Team lead", role: "Team lead" },
      null,
    ],
  );
  assert.deepEqual(s.definition, {
    metric:
      "PM compliance is the share of due PM cycles completed inside their tolerance window. Early, late, skipped and overdue cycles do not count as on time; paused and switched-off cycles are left out.",
    target: null,
    route:
      "A route checkpoint counts against the asset it checks, not against the route.",
  });

  await api("Admin", "PUT", target(), { target_percent: 75 });
  s = await summary({ days: 7 });
  assert.deepEqual(
    [s.site.target, s.site.state, s.site.more_on_time_needed],
    [75, "below_target", 2],
  );
  assert.equal(s.definition.target, "Target: at least 75%.");
  await api("Admin", "PUT", target(), { target_percent: 25 });
  s = await summary({ days: 7 });
  assert.deepEqual(
    [s.site.state, s.site.more_on_time_needed],
    ["on_target", null],
  );
});

it("rule 5: the switched-off list has one row per PM with its periods newest first, who, their role, when and why, and the cycles each left out; a waiting copy is not listed", async () => {
  await newSite("Example Bottling 5");
  clock = date(5);
  const boilerAsset = await makeAsset("Boiler B-9");
  const chiller = await makeAsset("Chiller H-10");
  const dryer = await makeAsset("Dryer D-11");
  const boiler = await makePm(boilerAsset);
  const chilled = await makePm(chiller, { title: "Clean coils" });
  await switchOff(boiler, "Planner", "Line rebuilt, new plan coming", 5);
  await setState(chiller, "in_service", "out_of_service", 5);
  await switchOff(chilled, "Planner", "Chiller replaced", 6);
  clock = date(5);
  const imported = await withActor(h.appPool, h.admin, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'import', true)");
    return createRecord(tx, "pm", {
      site_id: site,
      asset_id: dryer.id,
      title: "Drain condensate",
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
    });
  });
  await sweep(5);
  const pumpType = (
    await h.pool.query("SELECT id FROM asset_type WHERE name = 'Pump'")
  ).rows[0]?.id;
  await api(
    "Admin",
    "POST",
    `/api/sites/${site}/assets`,
    {
      id: randomUUID(),
      name: "Feed pump",
      location_id: line,
      parent_id: null,
      asset_type_id: pumpType,
      field_values: {},
    },
    201,
  );
  const waiting = await h.pool.query(
    "SELECT count(*)::int AS n FROM pm WHERE site_id=$1 AND not_switched_on_yet",
    [site],
  );
  assert.ok(waiting.rows[0].n > 0, "the new pump has copies waiting");

  await sweep(11);
  await switchOn(boiler, "Manager", 13);
  await switchOff(boiler, "Manager", "Waiting for parts", 14);
  await sweep(21);

  clock = date(22);
  const s = await checked();
  const list = s.switched_off.list;
  assert.deepEqual(
    list.map((r: Answer) => [r.pm.id, r.asset?.name, r.cycles]),
    [
      [boiler, "Boiler B-9", 2],
      [chilled, "Chiller H-10", 2],
      [imported.id, "Dryer D-11", 2],
    ],
  );
  assert.deepEqual([s.switched_off.pms, s.switched_off.cycles], [3, 6]);
  const period = (p: Answer) => [
    p.from,
    p.to,
    p.by,
    p.reason,
    p.imported,
    p.at,
    p.cycles.map((c: Answer) => [c.due_on, c.outcome]),
  ];
  assert.deepEqual(list[0].periods.map(period), [
    [
      on(14),
      null,
      { name: "Sample Manager", role: "Manager" },
      "Waiting for parts",
      false,
      date(14).toISOString(),
      [[on(20), "switched_off"]],
    ],
    [
      on(5),
      on(13),
      { name: "Sample Planner", role: "Planner" },
      "Line rebuilt, new plan coming",
      false,
      date(5).toISOString(),
      [[on(10), "switched_off"]],
    ],
  ]);
  assert.deepEqual(list[1].periods.map(period), [
    [
      on(6),
      null,
      { name: "Sample Planner", role: "Planner" },
      "Chiller replaced",
      false,
      date(6).toISOString(),
      [
        [on(20), "paused"],
        [on(10), "paused"],
      ],
    ],
  ]);
  assert.deepEqual(
    [
      list[2].periods.length,
      list[2].periods[0].imported,
      list[2].periods[0].from,
    ],
    [1, true, on(5)],
  );
  const offCycles = await cyclesOf({ outcome: "switched_off" });
  const importedCycle = offCycles.find((c) => c.pm.id === imported.id);
  assert.deepEqual(
    [importedCycle?.imported, importedCycle?.by, importedCycle?.reason],
    [true, null, null],
  );
  const latest = offCycles.find(
    (c) => c.pm.id === boiler && c.due_on === on(20),
  );
  assert.deepEqual(
    [latest?.imported, latest?.reason, latest?.by, latest?.at],
    [
      false,
      "Waiting for parts",
      { name: "Sample Manager", role: "Manager" },
      date(14).toISOString(),
    ],
  );

  const before = await summary({ from: on(14), to: on(22) });
  assert.deepEqual(
    before.switched_off.list.map((r: Answer) => [r.pm.id, r.periods.length]),
    [
      [boiler, 1],
      [chilled, 1],
      [imported.id, 1],
    ],
    "only periods that overlap the range",
  );

  const history = await h.pool.connect();
  try {
    await history.query("BEGIN");
    await history.query("SET LOCAL session_replication_role = replica");
    await history.query(
      `UPDATE audit_entry
       SET after_value = after_value - 'switched_off_by_import' - 'switched_off_at'
       WHERE table_name = 'pm' AND record_id = $1`,
      [imported.id],
    );
    await history.query("COMMIT");
  } finally {
    history.release();
  }

  await switchOn(imported.id, "Planner", 23);
  await switchOff(imported.id, "Planner", "import", 24);
  await sweep(31);
  clock = date(32);

  const repeated = (
    await cyclesOf({
      from: on(0),
      to: on(32),
      outcome: "switched_off",
    })
  ).filter((c) => c.pm.id === imported.id);
  assert.deepEqual(
    repeated.map((c) => [c.due_on, c.imported, c.by, c.reason]),
    [
      [on(30), false, { name: "Sample Planner", role: "Planner" }, "import"],
      [on(20), true, null, null],
      [on(10), true, null, null],
    ],
  );
});

it("rule 7: readers see only sites their role reads, nothing from another site, and no labour hours, rates or cost", async () => {
  const other = await newSite("Example Canning", "Europe/Berlin");
  clock = date(6);
  await makePm(await makeAsset("Canner Z-1"));
  const mine = await newSite("Example Bottling 7");
  clock = date(6);
  const own = await makeAsset("Filler F-7");
  await makePm(own, { estimated_hours: 2 });
  clock = date(12);
  const s = await checked();
  assert.deepEqual(
    s.assets.map((a: Answer) => a.asset.id),
    [own.id],
  );
  assert.deepEqual(
    (await cyclesOf()).map((c) => c.asset.id),
    [own.id],
  );
  const keys = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        keys.add(k);
        walk(x);
      }
  };
  walk(s);
  walk(await cyclesOf());
  assert.deepEqual(
    [...keys].filter((k) => /hour|labou?r|cost|wage|pay/i.test(k)),
    [],
  );

  for (const path of [
    `/api/sites/${mine}/pm-compliance`,
    `/api/sites/${mine}/pm-compliance/cycles`,
  ]) {
    for (const who of ["Requester", "Outsider"] as const)
      assert.equal((await call(who, "GET", path)).status, 404, who);
    for (const who of ["Technician", "Team lead", "Manager"] as const)
      assert.equal((await call(who, "GET", path)).status, 200, who);
  }
  await withActor(h.appPool, h.admin, (tx) =>
    tx.client.query(
      "UPDATE site_member SET deleted_at = now() WHERE site_id=$1 AND person_id=$2",
      [other, person("Viewer")],
    ),
  );
  assert.equal(
    (await call("Viewer", "GET", `/api/sites/${other}/pm-compliance`)).status,
    404,
  );
});

it("the range: the last 30 days by default on the site calendar, both ends included, and refusals for bad ranges and filters", async () => {
  await newSite("Example Bottling 8");
  clock = date(6);
  const pm = await makePm(await makeAsset("Filler F-8"));
  await complete(await orderOf(pm), 10);

  const day21AtSiteStillDay20InUtc = new Date("2025-10-21T11:00:00.000Z");
  clock = day21AtSiteStillDay20InUtc;
  const s = await summary();
  assert.deepEqual(s.range, { from: on(-8), to: on(21), today: on(21) });
  assert.equal(s.site.counts.on_time, 1);
  assert.deepEqual(
    (await summary({ to: on(21), from: on(21) })).range.to,
    on(21),
  );
  assert.deepEqual((await summary({ days: 7 })).range.from, on(15));
  assert.equal((await summary({ days: 90 })).range.from, on(-68));

  for (const [params, due] of [
    [{ from: on(10), to: on(10) }, 1],
    [{ from: on(11), to: on(21) }, 0],
    [{ from: on(1), to: on(9) }, 0],
  ] as const)
    assert.equal((await summary(params)).site.due, due, JSON.stringify(params));

  for (const [params, field, problem] of [
    [{ to: on(22), from: on(1) }, "to", "after_today"],
    [{ from: on(12), to: on(11) }, "from", "after_to"],
    [{ from: "2025-02-30", to: on(1) }, "from", "not_a_date"],
    [{ from: on(1) }, "to", "missing"],
    [{ days: 14 }, "days", "not_allowed"],
    [{ days: 7, from: on(1), to: on(2) }, "days", "two_ranges"],
  ] as const) {
    const refused = await api(
      "Viewer",
      "GET",
      `/api/sites/${site}/pm-compliance${query(params)}`,
      undefined,
      400,
    );
    assert.deepEqual(refused, { error: "bad_request", field, problem });
  }
  for (const [params, field] of [
    [{ outcome: "fine" }, "outcome"],
    [{ crew: "day" }, "crew"],
    [{ asset: "F-8" }, "asset"],
    [{ location: "Line 3" }, "location"],
    [{ plan: "none" }, "plan"],
  ] as const) {
    const refused = await api(
      "Viewer",
      "GET",
      `/api/sites/${site}/pm-compliance/cycles${query(params)}`,
      undefined,
      400,
    );
    assert.deepEqual(refused, {
      error: "bad_request",
      field,
      problem: "not_allowed",
    });
  }
});

it("meter and combined PMs: a meter cycle counts on the day it ended, an open one past its window today; a combined one on its due day when time governed", async () => {
  await newSite("Example Bottling 9");
  clock = date(5);
  const compressor = await makeAsset("Compressor A-12");
  const pump = await makeAsset("Pump P-13");
  const meterOf = async (asset: Answer, start: number) =>
    (
      await api(
        "Admin",
        "POST",
        `/api/sites/${site}/assets/${asset.id}/meters`,
        {
          name: "Run hours",
          kind: "counter",
          unit: "hr",
          flag_multiple: 1000,
          starting_reading: {
            id: randomUUID(),
            value: start,
            source: "typed",
            recorded_at: clock.toISOString(),
          },
        },
      )
    ).meter.id as string;
  const read = (meter: string, value: number, day: number) => {
    clock = date(day);
    return api(
      "Technician",
      "POST",
      `/api/sites/${site}/meters/${meter}/readings`,
      {
        id: randomUUID(),
        value,
        source: "typed",
        recorded_at: clock.toISOString(),
      },
    );
  };
  const hours = await meterOf(compressor, 1000);
  const oil = await makePm(compressor, {
    title: "Change oil",
    mode: "fixed",
    interval_days: undefined,
    start_on: undefined,
    lead_days: undefined,
    meter_id: hours,
    meter_interval: 500,
    start_reading: 1000,
  });
  const pumpHours = await meterOf(pump, 0);
  clock = date(6);
  const combined = await makePm(pump, {
    title: "Service pump",
    mode: "fixed",
    meter_id: pumpHours,
    meter_interval: 5000,
    start_reading: 0,
  });

  await read(hours, 1460, 8);
  await read(hours, 1500, 9);
  await complete(await orderOf(oil), 9);
  await read(pumpHours, 40, 10);
  await complete(await orderOf(combined), 10);
  await read(hours, 2100, 12);

  const shown = (await cyclesOf())
    .map((c) => [
      c.pm.name,
      c.due_on,
      c.due_reading,
      c.on,
      c.outcome,
      c.still_open,
    ])
    .sort((a, b) => `${a[0]}${a[2]}`.localeCompare(`${b[0]}${b[2]}`));
  assert.deepEqual(
    shown.map((r) =>
      r[0] === "Service pump" ? [r[0], r[1], r[3], r[4], r[5]] : r,
    ),
    [
      ["Change oil", null, 1500, on(9), "on_time", false],
      ["Change oil", null, 2000, on(12), "late", true],
      ["Service pump", on(10), on(10), "on_time", false],
    ],
  );
  await checked();
});

it("target: an Admin sets a whole percent from 1 to 100 or clears it, audited; other values and other roles are refused", async () => {
  await newSite("Example Bottling 10");
  const stored = async () =>
    (
      await h.pool.query<{ t: number | null }>(
        "SELECT pm_compliance_target AS t FROM site WHERE id=$1",
        [site],
      )
    ).rows[0]?.t;
  await api("Manager", "PUT", target(), { target_percent: 95 }, 403);
  await api("Outsider", "PUT", target(), { target_percent: 95 }, 404);
  for (const [value, problem] of [
    [0, "out_of_range"],
    [101, "out_of_range"],
    [1.5, "not_whole_percent"],
    ["95", "not_whole_percent"],
  ] as const) {
    const refused = await api(
      "Admin",
      "PUT",
      target(),
      { target_percent: value },
      400,
    );
    assert.deepEqual(refused, {
      error: "bad_request",
      field: "target_percent",
      problem,
    });
  }
  await api("Admin", "PUT", target(), {}, 400);
  assert.equal(await stored(), null);

  for (const value of [1, 100, null, 95]) {
    const saved = await api("Admin", "PUT", target(), {
      target_percent: value,
    });
    assert.deepEqual(saved, { target_percent: value });
    assert.equal(await stored(), value);
  }

  const trail = await h.pool.query<{ by: string; to: number | null }>(
    `SELECT created_by AS by, (after_value->>'pm_compliance_target')::int AS to
       FROM audit_entry WHERE table_name = 'site' AND record_id = $1 AND action = 'update'
        AND before_value->'pm_compliance_target' IS DISTINCT FROM after_value->'pm_compliance_target'
      ORDER BY id`,
    [site],
  );
  assert.deepEqual(
    trail.rows.map((r) => [r.by, r.to]),
    [1, 100, null, 95].map((v) => [person("Admin"), v]),
  );
  assert.equal(
    columnName("site", "pm_compliance_target"),
    "PM compliance target",
  );
  assert.equal((await summary()).site.target, 95);
});
