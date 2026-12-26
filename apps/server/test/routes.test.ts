import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  DEFAULT_CLOSE_OUT_RULES,
  dayIn,
  pmCompliance,
  routeCycleRecordOf,
} from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import { runPmSweep } from "../src/pms.ts";
import {
  closeOutRuleAt,
  noCloseOutRequired,
  noonZone,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Routes (#522, PM rule 1): one PM on a location walking its assets in
// order. Sample: Sample Works, Line 3 with Bay A under it and a Boiler room
// apart; the stops are a pump, Gearbox GB-12 and a fan.

let h: SyncHarness;
let site: string;
let clock: Date;
const people = new Map<string, { id: string; token: string }>();
const date = (n: number) => new Date(Date.UTC(2026, 9, 1 + n, 12));
const on = (n: number) => date(n).toISOString().slice(0, 10);

// biome-ignore lint/suspicious/noExplicitAny: the helper exercises several HTTP response shapes
type Answer = Record<string, any>;

async function api(
  who: string,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<Answer> {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await res.json()) as Answer;
  assert.equal(
    res.status,
    status,
    `${method} ${path}: ${JSON.stringify(data)}`,
  );
  return data;
}

const person = (who: string) => people.get(who)?.id as string;
const routes = () => `/api/sites/${site}/routes`;
const pmPath = (id: string) => `/api/sites/${site}/pms/${id}`;

async function push(
  who: string,
  change: Omit<Change, "change_id" | "base" | "made_at" | "site_id"> &
    Partial<Change>,
) {
  const res = await h.app.request("/api/sync/push", {
    method: "POST",
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      changes: [
        {
          change_id: randomUUID(),
          base: {},
          made_at: new Date().toISOString(),
          site_id: site,
          ...change,
        },
      ],
    }),
  });
  const data = (await res.json()) as Answer;
  assert.equal(res.status, 200, JSON.stringify(data));
  return data.receipts[0] as Receipt;
}

const applied = (receipt: Receipt) =>
  assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));

async function place(name: string, parent: string | null = null) {
  return withActor(h.appPool, h.admin, async (tx) =>
    createRecord(tx, "location", { site_id: site, name, parent_id: parent }),
  );
}

async function asset(name: string, location: string, code?: string) {
  return withActor(h.appPool, h.admin, async (tx): Promise<Answer> => {
    const made = await createRecord(tx, "asset", {
      site_id: site,
      location_id: location,
      name,
    });
    return code ? updateRecord(tx, "asset", made.id, { code }) : made;
  });
}

async function meter(of: Answer, name = "Run hours") {
  return withActor(h.appPool, h.admin, async (tx) =>
    createRecord(tx, "meter", {
      site_id: site,
      asset_id: of.id,
      name,
      kind: "counter",
      unit: "h",
    }),
  );
}

const step = (title: string, required = true) => ({
  section: "",
  kind: "pass_fail",
  title,
  required,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
});

const stop = (of: Answer, extra: Answer = {}) => ({
  asset_id: of.id,
  ...extra,
});

async function makeRoute(
  location: string,
  stops: unknown[],
  over: Answer = {},
) {
  return api(
    "Planner",
    "POST",
    routes(),
    {
      location_id: location,
      title: "Line 3 weekly round",
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
      checkpoints: stops,
      ...over,
    },
    201,
  );
}

const read = (id: string) => api("Viewer", "GET", `${routes()}/${id}`);

async function orderOf(id: string): Promise<string> {
  const { open_work_order } = await read(id);
  assert.ok(open_work_order?.id, "the route has an open work order");
  return open_work_order.id;
}

async function sweep(day: number) {
  clock = date(day);
  return runPmSweep(h.appPool, clock);
}

const move = (
  who: string,
  order: string,
  kind: string,
  from: string,
  status = 200,
) => api(who, "POST", `/api/work-orders/${order}/${kind}`, { from }, status);

/** Planned, scheduled with the Technician leading, and started. */
async function started(order: string) {
  await api("Planner", "PATCH", `/api/work-orders/${order}`, {
    lead_id: person("Technician"),
    assignee_ids: [],
  });
  await move("Planner", order, "plan", "approved");
  await readyToSchedule(h.appPool, person("Planner"), order);
  await move("Planner", order, "schedule", "planned");
  await move("Technician", order, "start", "scheduled");
}

/** A route's answer whatever its status, for requests sent together. */
async function raw(who: string, path: string, body: unknown) {
  const res = await h.app.request(path, {
    method: "POST",
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Answer };
}

/** Sends the requests while another writer holds the order, so they run in this order, one waiting on the other. */
async function queued(
  order: string,
  send: [() => ReturnType<typeof raw>, () => ReturnType<typeof raw>],
) {
  const holder = await h.pool.connect();
  const sent: ReturnType<typeof raw>[] = [];
  try {
    await holder.query("BEGIN");
    await holder.query(
      "SELECT 1 FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
      [order],
    );
    for (const one of send) {
      sent.push(one());
      for (let tries = 0; ; tries++) {
        const { rows } = await h.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (rows[0]?.n === sent.length) break;
        assert.ok(tries < 100, "the request waits for the order's lock");
        await delay(20);
      }
    }
  } finally {
    await holder.query("COMMIT");
    holder.release();
  }
  return Promise.all(sent);
}

/** Changes a row past every rule, as a wrong repair in the database could. */
async function repair(sql: string, values: unknown[]) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(sql, values);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

/** Its active stops with no result. */
async function undecided(order: string) {
  const { rows } = await h.pool.query(
    `SELECT c.id FROM work_order_checkpoint c
     WHERE c.work_order_id = $1 AND c.deleted_at IS NULL AND c.state = 'active'
       AND NOT EXISTS (SELECT 1 FROM checkpoint_result r WHERE r.checkpoint_id = c.id)`,
    [order],
  );
  return rows;
}

const checklist = (order: string) =>
  api("Viewer", "GET", `/api/work-orders/${order}/checklist`);

async function checkpointIds(order: string): Promise<string[]> {
  return (await checklist(order)).checkpoints.map((c: Answer) => c.id);
}

const decide = (
  who: string,
  order: string,
  checkpoint: string,
  result: Answer,
  status = 201,
) =>
  api(
    who,
    "POST",
    `/api/work-orders/${order}/checkpoints/results`,
    { id: randomUUID(), checkpoint_id: checkpoint, ...result },
    status,
  );

async function setState(of: Answer, from: string, to: string, day: number) {
  clock = date(day);
  await api("Planner", "POST", `/api/assets/${of.id}/state`, { from, to });
}

async function retire(of: Answer, day: number) {
  clock = date(day);
  await api("Admin", "POST", `/api/assets/${of.id}/retire`, {
    reason: "Scrapped after the line rebuild",
    children: "move_up",
    child_ids: [],
  });
}

before(async () => {
  clock = date(6);
  h = await startSyncHarness({ now: () => clock.getTime() });
  site = (await h.createSite("Sample Works", [])).id;
  await noCloseOutRequired(h.appPool, site);
  for (const role of [
    "Planner",
    "Supervisor",
    "Team lead",
    "Manager",
    "Admin",
    "Technician",
    "Viewer",
  ] as const) {
    const id = await h.person(`Sample ${role}`);
    await withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: id,
        roles: [role],
      }),
    );
    people.set(role, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

describe("a route's plan (#522, PM rule 1)", () => {
  it("is made on a location with its assets in order and a time trigger, by those who build PMs, with every refusal", async () => {
    clock = date(6);
    const line = await place("Line 3");
    const bay = await place("Bay A", line.id);
    const boiler = await place("Boiler room");
    const pump = await asset("Pump", line.id, "PU-1");
    const gearbox = await asset("Gearbox", bay.id, "GB-12");
    const outside = await asset("Boiler feed pump", boiler.id);
    const old = await asset("Old press", line.id);
    await retire(old, 6);
    const hours = await meter(pump);
    const base = {
      location_id: line.id,
      title: "Line 3 weekly round",
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
    };
    const make = (who: string, body: Answer, status: number) =>
      api(who, "POST", routes(), { ...base, ...body }, status);

    for (const who of ["Technician", "Viewer"])
      assert.equal(
        (await make(who, { checkpoints: [stop(pump)] }, 403)).error,
        "role_refused",
      );
    const refusals: [Answer, Answer][] = [
      [{}, { field: "checkpoints", problem: "invalid" }],
      [{ checkpoints: [] }, { field: "checkpoints", problem: "invalid" }],
      [
        { checkpoints: [stop(pump), stop(pump)] },
        { field: "checkpoints", problem: "asset_twice", index: 1 },
      ],
      [
        { checkpoints: [stop(pump), stop(outside)] },
        { field: "checkpoints", problem: "asset_outside_location", index: 1 },
      ],
      [
        { checkpoints: [stop(old)] },
        { field: "checkpoints", problem: "asset_retired", index: 0 },
      ],
      [
        { checkpoints: [{ asset_id: randomUUID() }] },
        { field: "checkpoints", problem: "asset_not_found", index: 0 },
      ],
      [
        {
          checkpoints: [
            stop(gearbox, {
              readings: [{ meter_id: hours.id, required: true }],
            }),
          ],
        },
        {
          field: "checkpoints",
          problem: "meter_not_on_asset",
          index: 0,
          item: 0,
        },
      ],
      [
        { checkpoints: [stop(pump, { checklist: [step("")] })] },
        { field: "checkpoints", index: 0 },
      ],
      [
        { checkpoints: [stop(pump)], location_id: randomUUID() },
        { field: "location_id" },
      ],
      [{ checkpoints: [stop(pump)], asset_id: pump.id }, { field: "asset_id" }],
      [
        { checkpoints: [stop(pump)], meter_id: hours.id, interval_value: 500 },
        { field: "meter_id" },
      ],
      [
        { checkpoints: [stop(pump)], work_type: "corrective" },
        { field: "work_type" },
      ],
      [
        { checkpoints: [stop(pump)], interval_days: 0 },
        { field: "interval_days" },
      ],
    ];
    for (const [body, want] of refusals) {
      const got = await make("Planner", body, 400);
      for (const [key, value] of Object.entries(want))
        assert.equal(
          got[key],
          value,
          `${JSON.stringify(body)}: ${JSON.stringify(got)}`,
        );
    }

    const made = await make(
      "Planner",
      {
        checkpoints: [
          stop(pump, {
            checklist: [step("Seal dry")],
            readings: [{ meter_id: hours.id, required: true }],
          }),
          stop(gearbox),
        ],
      },
      201,
    );
    assert.equal(made.pm.kind, "route");
    assert.equal(made.pm.asset_id, null);
    assert.equal(made.pm.location_id, line.id);
    assert.equal(made.pm.work_type, "preventive");
    assert.deepEqual(made.location, {
      id: line.id,
      name: "Line 3",
      path: ["Line 3"],
    });
    assert.deepEqual(
      made.stops.map((s: Answer) => [
        s.position,
        s.asset_name,
        s.asset_code,
        s.asset_state,
        s.place?.name,
        s.retired_at,
      ]),
      [
        [1, "Pump", "PU-1", "in_service", "Line 3", null],
        [2, "Gearbox", "GB-12", "in_service", "Bay A", null],
      ],
    );
    assert.deepEqual(made.stops[0].readings, [
      { meter_id: hours.id, required: true },
    ]);
    assert.equal(made.stops[0].checklist[0].title, "Seal dry");
  });

  it("edits, reorders, keeps versions and applies them to an open order that has not started", async () => {
    clock = date(6);
    const line = await place("Line 4");
    const pump = await asset("Line 4 pump", line.id);
    const gearbox = await asset("Line 4 gearbox", line.id);
    const fan = await asset("Line 4 fan", line.id);
    const made = await makeRoute(line.id, [stop(pump), stop(gearbox)]);
    const id = made.pm.id;
    const order = await orderOf(id);
    const assetsOn = async () =>
      (await checklist(order)).checkpoints.map((c: Answer) => c.asset_id);
    assert.deepEqual(await assetsOn(), [pump.id, gearbox.id]);

    assert.equal(
      (
        await api(
          "Technician",
          "PATCH",
          `${routes()}/${id}`,
          { version: made.pm.version, title: "Mine" },
          403,
        )
      ).error,
      "role_refused",
    );
    assert.equal(
      (
        await api(
          "Planner",
          "PATCH",
          `${routes()}/${id}`,
          { version: made.pm.version + 1, title: "Stale" },
          409,
        )
      ).error,
      "pm_changed",
    );
    const edited = await api("Planner", "PATCH", `${routes()}/${id}`, {
      version: made.pm.version,
      checkpoints: [stop(fan), stop(gearbox), stop(pump)],
    });
    assert.deepEqual(
      edited.stops.map((s: Answer) => s.asset_id),
      [fan.id, gearbox.id, pump.id],
    );
    // The open order keeps the stops it was made with until a Planner applies the new version.
    assert.deepEqual(await assetsOn(), [pump.id, gearbox.id]);
    const { versions } = await api("Viewer", "GET", `${pmPath(id)}/versions`);
    assert.equal(versions.length, 2);
    const v2 = await api("Viewer", "GET", `${pmPath(id)}/versions/2`);
    assert.deepEqual(
      v2.snapshot.checkpoints.map((c: Answer) => c.asset_id),
      [fan.id, gearbox.id, pump.id],
    );
    await api(
      "Technician",
      "POST",
      `${pmPath(id)}/apply`,
      { pm_version: 2, work_order_id: order },
      403,
    );
    await api("Planner", "POST", `${pmPath(id)}/apply`, {
      pm_version: 2,
      work_order_id: order,
    });
    assert.deepEqual(await assetsOn(), [fan.id, gearbox.id, pump.id]);
    assert.deepEqual(
      (await checklist(order)).checkpoints.map((c: Answer) => c.position),
      [1, 2, 3],
    );

    // The asset PM's own save and template routes are not a route's.
    assert.equal(
      (
        await api(
          "Planner",
          "PATCH",
          pmPath(id),
          { version: edited.pm.version, title: "Through the PM page" },
          400,
        )
      ).field,
      "kind",
    );

    await started(order);
    assert.equal(
      (await read(id)).open_work_order.assigned_to,
      "Sample Technician",
    );
    const again = await api("Planner", "PATCH", `${routes()}/${id}`, {
      version: (await read(id)).pm.version,
      checkpoints: [stop(pump)],
    });
    assert.equal(
      (
        await api(
          "Planner",
          "POST",
          `${pmPath(id)}/apply`,
          { pm_version: again.version.number, work_order_id: order },
          409,
        )
      ).error,
      "work_order_started",
    );
    assert.deepEqual(await assetsOn(), [fan.id, gearbox.id, pump.id]);
  });

  it("lists routes apart from asset PMs, and an asset PM list and page answer as before", async () => {
    clock = date(6);
    const line = await place("Line 5");
    const pump = await asset("Line 5 pump", line.id);
    const route = (await makeRoute(line.id, [stop(pump)])).pm.id;
    const pm = await api(
      "Planner",
      "POST",
      `/api/sites/${site}/pms`,
      {
        asset_id: pump.id,
        title: "Grease bearings",
        interval_days: 10,
        start_on: on(0),
        lead_days: 4,
      },
      201,
    );
    const listed = await api("Viewer", "GET", `/api/sites/${site}/pms`);
    assert.ok(listed.pms.some((p: Answer) => p.id === pm.pm.id));
    assert.equal(
      listed.pms.some((p: Answer) => p.id === route),
      false,
      "a route row would break a build whose PM reader needs an asset",
    );
    assert.equal("kind" in pm.pm, false);
    assert.equal("stops" in pm, false);
    const { routes: rows } = await api("Viewer", "GET", routes());
    const row = rows.find((r: Answer) => r.id === route);
    assert.ok(row);
    assert.equal(
      rows.some((r: Answer) => r.id === pm.pm.id),
      false,
    );
    assert.equal(row.location.name, "Line 5");
    assert.equal(row.stops[0].asset_name, "Line 5 pump");
    assert.equal(row.open_due_on, on(10));
    assert.equal(row.next_due_on, on(20));
    assert.equal(row.open_work_order.assigned_to, null);
    assert.deepEqual(row.open_work_order.progress, {
      done: 0,
      skipped: 0,
      left_out: 0,
      to_do: 1,
      total: 1,
      next: row.open_work_order.checkpoints[0].id,
    });
    assert.equal(
      (await api("Viewer", "GET", `${routes()}/${pm.pm.id}`, undefined, 404))
        .error,
      "not_found",
    );
    const stranger = await h.person("Olu Outsider");
    people.set("Outsider", {
      id: stranger,
      token: (await h.signIn(stranger)).token,
    });
    await api("Outsider", "GET", routes(), undefined, 404);
  });
});

describe("a route's work order (#522)", () => {
  it("makes one order per cycle on the location, a checkpoint per asset in order with its steps and meters, and a reading there lands on that asset's meter", async () => {
    clock = date(6);
    const line = await place("Line 6");
    const pump = await asset("Line 6 pump", line.id);
    const gearbox = await asset("Line 6 gearbox", line.id);
    const fan = await asset("Line 6 fan", line.id);
    const pumpHours = await meter(pump);
    const gearboxHours = await meter(gearbox);
    const id = (
      await makeRoute(line.id, [
        stop(pump, {
          checklist: [step("Seal dry")],
          readings: [{ meter_id: pumpHours.id, required: true }],
        }),
        stop(gearbox, {
          checklist: [step("Oil level", false), step("Breather clear")],
          readings: [{ meter_id: gearboxHours.id, required: false }],
        }),
        stop(fan),
      ])
    ).pm.id;
    const order = await orderOf(id);
    const { work_order } = await api(
      "Viewer",
      "GET",
      `/api/work-orders/${order}`,
    );
    assert.equal(work_order.asset_id, null);
    assert.equal(work_order.location_id, line.id);
    assert.equal(work_order.pm.id, id);
    assert.equal(work_order.pm.due_on, on(10));
    const view = await checklist(order);
    assert.deepEqual(
      view.checkpoints.map((c: Answer) => [c.position, c.asset_id, c.state]),
      [
        [1, pump.id, "active"],
        [2, gearbox.id, "active"],
        [3, fan.id, "active"],
      ],
    );
    assert.deepEqual(view.checkpoints[0].readings, [
      { meter_id: pumpHours.id, required: true },
    ]);
    const [atPump, atGearbox] = view.checkpoints.map((c: Answer) => c.id);
    assert.deepEqual(
      view.steps.map((s: Answer) => [s.title, s.checkpoint_id]),
      [
        ["Seal dry", atPump],
        ["Oil level", atGearbox],
        ["Breather clear", atGearbox],
      ],
    );
    // A second sweep the same day makes no second order.
    await sweep(7);
    const orders = await h.pool.query(
      "SELECT id FROM work_order WHERE pm_id = $1",
      [id],
    );
    assert.equal(orders.rowCount, 1);

    await started(order);
    assert.equal(
      (await decide("Technician", order, atPump, { status: "done" }, 409))
        .error,
      "checkpoint_incomplete",
    );
    const sealDry = view.steps[0].id;
    await api(
      "Technician",
      "POST",
      `/api/work-orders/${order}/checklist/results`,
      {
        id: randomUUID(),
        step_id: sealDry,
        outcome: "pass",
      },
      201,
    );
    assert.equal(
      (await decide("Technician", order, atPump, { status: "done" }, 409))
        .error,
      "checkpoint_incomplete",
      "the pump's run hours are still to read",
    );
    const reading = randomUUID();
    applied(
      await push("Technician", {
        table: "meter_reading",
        record_id: reading,
        op: "create",
        fields: {
          meter_id: pumpHours.id,
          work_order_id: order,
          value: 1200,
          source: "typed",
        },
      }),
    );
    const stored = await h.pool.query(
      `SELECT r.source, m.asset_id FROM meter_reading r JOIN meter m ON m.id = r.meter_id
       WHERE r.id = $1`,
      [reading],
    );
    assert.deepEqual(stored.rows, [
      { source: "route_checkpoint", asset_id: pump.id },
    ]);
    const meterPage = await api(
      "Viewer",
      "GET",
      `/api/sites/${site}/meters/${pumpHours.id}`,
    );
    assert.equal(meterPage.readings[0].source, "route_checkpoint");
    // A meter of an asset that is not a stop is not read on this order.
    const stray = await meter(await asset("Line 6 compressor", line.id));
    const refused = await push("Technician", {
      table: "meter_reading",
      record_id: randomUUID(),
      op: "create",
      fields: {
        meter_id: stray.id,
        work_order_id: order,
        value: 5,
        source: "typed",
      },
    });
    assert.equal(refused.outcome, "refused", JSON.stringify(refused));
    await decide("Technician", order, atPump, { status: "done" });
    const progress = (await read(id)).open_work_order.progress;
    assert.deepEqual(progress, {
      done: 1,
      skipped: 0,
      left_out: 0,
      to_do: 2,
      total: 3,
      next: atGearbox,
    });
  });

  it("refuses Complete until every stop is done or skipped with a reason, lets whoever does the work skip one, and keeps a second result without counting it", async () => {
    clock = date(6);
    const line = await place("Line 7");
    const pump = await asset("Line 7 pump", line.id);
    const gearbox = await asset("Line 7 gearbox", line.id);
    const fan = await asset("Line 7 fan", line.id);
    const id = (
      await makeRoute(line.id, [
        stop(pump),
        stop(gearbox, { checklist: [step("Breather clear")] }),
        stop(fan),
      ])
    ).pm.id;
    const order = await orderOf(id);
    const [atPump, atGearbox, atFan] = (await checkpointIds(order)) as [
      string,
      string,
      string,
    ];
    await started(order);
    await decide("Technician", order, atPump, { status: "done" });
    assert.equal(
      (await move("Technician", order, "complete", "in_progress", 409)).error,
      "work_order_closeout_incomplete",
    );
    assert.equal(
      (
        await decide(
          "Technician",
          order,
          atGearbox,
          {
            status: "skipped",
          },
          400,
        )
      ).error,
      "bad_request",
    );
    assert.equal(
      (
        await decide(
          "Viewer",
          order,
          atGearbox,
          {
            status: "skipped",
            reason: "Guard locked out",
          },
          403,
        )
      ).error,
      "role_refused",
    );
    await decide("Technician", order, atGearbox, {
      status: "skipped",
      reason: "Guard locked out",
    });
    // The skipped stop's required step no longer blocks Complete; the undecided stop does.
    assert.equal(
      (await move("Technician", order, "complete", "in_progress", 409)).error,
      "work_order_checkpoints_undecided",
    );
    await decide("Technician", order, atFan, { status: "done" });
    assert.equal((await checklist(order)).state.done_for_complete, true);
    await decide("Supervisor", order, atPump, {
      status: "skipped",
      reason: "Second look",
    });
    const open = (await read(id)).open_work_order;
    assert.equal(open.checkpoints[0].result.status, "done");
    assert.equal(open.checkpoints[0].result.recorded_by, person("Technician"));
    assert.equal((await checklist(order)).checkpoint_results.length, 4);
    // Technicians do the work but never skip a whole cycle.
    assert.equal(
      (
        await api(
          "Technician",
          "POST",
          `${pmPath(id)}/skip`,
          { kind: "skip", cycle_index: 1, reason: "Busy week" },
          403,
        )
      ).error,
      "role_refused",
    );
    await move("Technician", order, "complete", "in_progress");
    const done = await read(id);
    assert.deepEqual(
      done.outcomes[0].checkpoints.map((c: Answer) => [c.asset_id, c.outcome]),
      [
        [pump.id, done.outcomes[0].checkpoints[0].outcome],
        [gearbox.id, "skipped"],
        [fan.id, done.outcomes[0].checkpoints[2].outcome],
      ],
    );
    assert.notEqual(done.outcomes[0].checkpoints[0].outcome, "skipped");
    assert.equal(done.outcomes[0].counts.skipped, 1);
    assert.equal(done.open_work_order, null);
  });

  it("names the stop's asset in the audit trail when a stop is done or skipped", async () => {
    clock = date(6);
    const line = await place("Line 8");
    const pump = await asset("Line 8 pump", line.id, "L8-PMP");
    const fan = await asset("Line 8 fan", line.id, "L8-FAN");
    const { pm } = await makeRoute(line.id, [stop(pump), stop(fan)]);
    const order = await orderOf(pm.id);
    const [atPump, atFan] = (await checkpointIds(order)) as [string, string];
    await started(order);
    await decide("Technician", order, atPump, { status: "done" });
    await decide("Technician", order, atFan, {
      status: "skipped",
      reason: "Guard locked out",
    });
    const filter = new URLSearchParams({ table: "work_order", record: order });
    const { entries } = await api(
      "Viewer",
      "GET",
      `/api/sites/${site}/audit?${filter}`,
    );
    const stops = entries
      .flatMap((e: Answer) => e.fields)
      .filter((c: Answer) => c.name === "Checkpoint")
      .map((c: Answer) => c.after);
    assert.deepEqual(stops.sort(), ["L8-FAN Line 8 fan", "L8-PMP Line 8 pump"]);
  });

  it("moves a meter PM on the stop's asset by the reading taken at the stop, and leaves that asset's default PM alone", async () => {
    clock = date(6);
    const line = await place("Line 18");
    const type = (
      await h.pool.query<{ id: string }>(
        "SELECT id FROM asset_type WHERE name = 'Pump' LIMIT 1",
      )
    ).rows[0]?.id;
    assert.ok(type);
    const pump = (
      await api(
        "Admin",
        "POST",
        `/api/sites/${site}/assets`,
        { name: "Line 18 pump", location_id: line.id, asset_type_id: type },
        201,
      )
    ).asset as Answer;
    const hours = await meter(pump);
    const oil = (
      await api(
        "Planner",
        "POST",
        `/api/sites/${site}/pms`,
        {
          asset_id: pump.id,
          title: "Change the oil",
          meter_id: hours.id,
          meter_interval: 500,
          start_reading: 0,
          meter_lead_percent: 10,
        },
        201,
      )
    ).pm;
    const copies = async () =>
      (
        await h.pool.query<{ schedule: unknown; switched_off: boolean }>(
          `SELECT id, schedule, switched_off, version FROM pm
            WHERE asset_id = $1 AND copied_from_type_id IS NOT NULL ORDER BY id`,
          [pump.id],
        )
      ).rows;
    const copied = await copies();
    assert.ok(copied.length > 0 && copied.every((pm) => pm.switched_off));

    const id = (
      await makeRoute(line.id, [
        stop(pump, { readings: [{ meter_id: hours.id, required: true }] }),
      ])
    ).pm.id;
    const order = await orderOf(id);
    await started(order);
    const [atPump] = await checkpointIds(order);
    applied(
      await push("Technician", {
        table: "meter_reading",
        record_id: randomUUID(),
        op: "create",
        fields: {
          meter_id: hours.id,
          work_order_id: order,
          value: 460,
          source: "typed",
        },
      }),
    );
    const page = await api("Viewer", "GET", pmPath(oil.id));
    assert.equal(page.open_work_order?.pm_due_reading, 500);
    assert.notEqual(page.open_work_order.id, order);

    await decide("Technician", order, atPump as string, { status: "done" });
    await move("Technician", order, "complete", "in_progress");
    assert.equal((await read(id)).outcomes[0].checkpoints[0].asset_id, pump.id);
    assert.ok(
      (await api("Viewer", "GET", pmPath(oil.id))).open_work_order,
      "completing the route leaves the meter PM's order open",
    );
    assert.deepEqual(await copies(), copied);
  });

  it("raises a follow-up from a failed step at a stop for that stop's asset", async () => {
    clock = date(6);
    const line = await place("Line 8");
    const pump = await asset("Line 8 pump", line.id);
    const fan = await asset("Line 8 fan", line.id);
    const id = (
      await makeRoute(line.id, [
        stop(pump, { checklist: [step("Seal dry")] }),
        stop(fan),
      ])
    ).pm.id;
    const order = await orderOf(id);
    await started(order);
    const sealDry = (await checklist(order)).steps[0].id;
    await api(
      "Technician",
      "POST",
      `/api/work-orders/${order}/checklist/results`,
      {
        id: randomUUID(),
        step_id: sealDry,
        outcome: "fail",
      },
      201,
    );
    const body = {
      asset_id: null,
      location_id: line.id,
      title: "Failed: Seal dry",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
      follow_up_of: order,
      follow_up_step_id: sealDry,
    };
    const raised = await api(
      "Technician",
      "POST",
      `/api/sites/${site}/work-orders`,
      body,
      201,
    );
    assert.equal(raised.work_order.asset_id, pump.id);
    assert.equal(raised.work_order.follow_up_step_id, sealDry);
    const wrong = await api(
      "Technician",
      "POST",
      `/api/sites/${site}/work-orders`,
      { ...body, asset_id: fan.id, location_id: null },
      409,
    );
    assert.equal(wrong.error, "work_order_checkpoint_invalid");
  });

  it("sends no failed steps on a route's outcome (#1059)", async () => {
    clock = date(6);
    const line = await place("Line 1059");
    const pump = await asset("Line 1059 pump", line.id);
    const id = (
      await makeRoute(line.id, [stop(pump, { checklist: [step("Seal dry")] })])
    ).pm.id;
    const order = await orderOf(id);
    const [atPump] = (await checkpointIds(order)) as [string];
    await started(order);
    await api(
      "Technician",
      "POST",
      `/api/work-orders/${order}/checklist/results`,
      {
        id: randomUUID(),
        step_id: (await checklist(order)).steps[0].id,
        outcome: "fail",
      },
      201,
    );
    await decide("Technician", order, atPump, { status: "done" });
    await move("Technician", order, "complete", "in_progress");
    const [last] = (await read(id)).outcomes;
    assert.equal(last.work_order_id, order);
    assert.equal("failed_steps" in last, false);
  });

  it("puts labour and other cost on the location and no asset, and lets a part line name one stop's asset", async (t) => {
    clock = date(6);
    const line = await place("Line 9");
    const pump = await asset("Line 9 pump", line.id);
    const fan = await asset("Line 9 fan", line.id);
    const elsewhere = await asset("Line 9 spare", line.id);
    const id = (await makeRoute(line.id, [stop(pump), stop(fan)])).pm.id;
    const order = await orderOf(id);
    await started(order);
    await api(
      "Technician",
      "POST",
      `/api/work-orders/${order}/other-costs`,
      {
        id: randomUUID(),
        description: "Scaffold tower, one day",
        amount: "40.00",
        category_key: "consumables",
        receipt_media_id: null,
      },
      201,
    );
    // At midday a rate from today covers time added a few minutes back (#608).
    const zone = noonZone();
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", site, { time_zone: zone }),
    );
    t.after(() =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site", site, { time_zone: "Europe/Berlin" }),
      ),
    );
    const today = dayIn(zone, new Date());
    const rate = await api("Admin", "POST", `/api/sites/${site}/labour-rates`, {
      target: { kind: "site_default" },
      rate: "60",
      from: today,
    });
    assert.ok(rate);
    await api(
      "Technician",
      "POST",
      `/api/work-orders/${order}/time`,
      {
        kind: "manual",
        started_at: new Date(Date.now() - 180_000).toISOString(),
        ended_at: new Date(Date.now() - 60_000).toISOString(),
      },
      201,
    );
    const where = `?from=${today.slice(0, 4)}-01-01&to=${today}`;
    const atLine = await api(
      "Manager",
      "GET",
      `/api/locations/${line.id}/cost${where}`,
    );
    assert.deepEqual(atLine.other, { amount: "40.00", lines: 1 });
    assert.equal(atLine.labour.amount, "2.00");
    assert.equal(atLine.work_orders, 1);
    for (const each of [pump, fan]) {
      const atAsset = await api(
        "Manager",
        "GET",
        `/api/assets/${each.id}/cost${where}`,
      );
      assert.equal(atAsset.total, "0.00");
      assert.equal(atAsset.work_orders, 0);
    }

    const closeOut = (parts: unknown, status = 200) =>
      api(
        "Technician",
        "PATCH",
        `/api/work-orders/${order}/close-out`,
        { parts_used: parts },
        status,
      );
    assert.equal(
      (
        await closeOut(
          [{ name: "V-belt", quantity: 1, asset_id: elsewhere.id }],
          409,
        )
      ).error,
      "work_order_closeout_invalid",
    );
    await closeOut([
      { name: "V-belt", quantity: 2, asset_id: fan.id },
      { name: "Grease cartridge", quantity: 1 },
    ]);
    const kept = await h.pool.query(
      "SELECT parts_used FROM work_order_closeout WHERE id = $1",
      [order],
    );
    assert.deepEqual(kept.rows[0]?.parts_used, [
      { name: "V-belt", quantity: 2, asset_id: fan.id },
      { name: "Grease cartridge", quantity: 1 },
    ]);
  });
});

describe("a route's stops follow their assets (#522, PM rule 1)", () => {
  it("leaves a paused asset's stop out, brings it back when the asset returns, and drops a Retired one", async () => {
    clock = date(6);
    const line = await place("Line 10");
    const pump = await asset("Line 10 pump", line.id);
    const gearbox = await asset("Line 10 gearbox", line.id);
    const fan = await asset("Line 10 fan", line.id);
    const id = (
      await makeRoute(line.id, [stop(pump), stop(gearbox), stop(fan)])
    ).pm.id;
    const order = await orderOf(id);
    const [atPump, atGearbox, atFan] = await checkpointIds(order);
    const states = async () =>
      (await checklist(order)).checkpoints.map((c: Answer) => c.state);
    await started(order);

    await setState(gearbox, "in_service", "out_of_service", 7);
    assert.deepEqual(await states(), ["active", "left_out", "active"]);
    assert.equal((await read(id)).open_work_order.progress.left_out, 1);
    assert.equal(
      (
        await decide(
          "Technician",
          order,
          atGearbox as string,
          { status: "done" },
          409,
        )
      ).error,
      "checkpoint_left_out",
    );
    await decide("Technician", order, atPump as string, { status: "done" });
    // Complete waits only for the stops still on the route.
    await setState(gearbox, "out_of_service", "in_service", 8);
    assert.deepEqual(await states(), ["active", "active", "active"]);
    await retire(fan, 8);
    assert.deepEqual(await states(), ["active", "active", "dropped"]);
    const page = await read(id);
    assert.equal(page.stops[2].asset_state, "retired");
    assert.ok(page.stops[2].retired_at);
    assert.equal(page.pm.state, "on");
    assert.equal(
      (
        await decide(
          "Technician",
          order,
          atFan as string,
          { status: "done" },
          409,
        )
      ).error,
      "checkpoint_left_out",
    );
    assert.equal(
      (await move("Technician", order, "complete", "in_progress", 409)).error,
      "work_order_checkpoints_undecided",
    );
    await decide("Technician", order, atGearbox as string, { status: "done" });
    clock = date(9);
    await move("Technician", order, "complete", "in_progress");
    const outcome = (await read(id)).outcomes[0];
    assert.deepEqual(
      outcome.checkpoints.map((c: Answer) => c.asset_id),
      [pump.id, gearbox.id],
    );
    // The next cycle's order has no stop for the Retired fan.
    await sweep(16);
    const next = await orderOf(id);
    assert.notEqual(next, order);
    assert.deepEqual(
      (await checklist(next)).checkpoints
        .filter((c: Answer) => c.state === "active")
        .map((c: Answer) => c.asset_id),
      [pump.id, gearbox.id],
    );
  });

  it("records a cycle paused with no order when every asset is paused, cancels an open one saying why, and resumes", async () => {
    clock = date(6);
    const line = await place("Line 11");
    const pump = await asset("Line 11 pump", line.id);
    const fan = await asset("Line 11 fan", line.id);
    const id = (await makeRoute(line.id, [stop(pump), stop(fan)])).pm.id;
    const order = await orderOf(id);

    await setState(pump, "in_service", "out_of_service", 7);
    assert.equal(
      (await api("Viewer", "GET", `/api/work-orders/${order}`)).work_order
        .status,
      "approved",
      "one asset still in service keeps the order",
    );
    await setState(fan, "in_service", "in_storage", 8);
    const cancelled = await h.pool.query(
      `SELECT w.status, e.reason, e.reason_message_key FROM work_order w
       JOIN work_order_event e ON e.work_order_id = w.id AND e.kind = 'cancelled'
       WHERE w.id = $1`,
      [order],
    );
    assert.deepEqual(cancelled.rows, [
      {
        status: "cancelled",
        reason: "Every asset on the route is paused",
        reason_message_key: "session.records.routePaused",
      },
    ]);
    const paused = await read(id);
    assert.equal(paused.pm.state, "paused");
    assert.deepEqual(
      paused.outcomes.map((o: Answer) => [o.due_on, o.outcome]),
      [[on(10), "paused"]],
    );
    await sweep(21);
    assert.deepEqual(
      (await read(id)).outcomes.map((o: Answer) => [o.due_on, o.outcome]),
      [
        [on(20), "paused"],
        [on(10), "paused"],
      ],
    );
    const orders = await h.pool.query(
      "SELECT status FROM work_order WHERE pm_id = $1",
      [id],
    );
    assert.deepEqual(orders.rows, [{ status: "cancelled" }]);

    await setState(fan, "in_storage", "in_service", 25);
    const back = await read(id);
    assert.equal(back.pm.state, "on");
    assert.equal(back.pm.next_due_on, on(30));
    await sweep(26);
    const next = await orderOf(id);
    assert.deepEqual(
      (await checklist(next)).checkpoints.map((c: Answer) => [
        c.asset_id,
        c.state,
      ]),
      [
        [pump.id, "left_out"],
        [fan.id, "active"],
      ],
    );
  });
});

describe("a route's cycles (#522, PM rules 7 to 9)", () => {
  it("keeps an open order's stops when its route is edited and the next due day passes, and completes", async () => {
    clock = date(6);
    const line = await place("Line 15");
    const pump = await asset("Line 15 pump", line.id);
    const fan = await asset("Line 15 fan", line.id);
    const id = (await makeRoute(line.id, [stop(pump)], { mode: "fixed" })).pm
      .id;
    const order = await orderOf(id);
    await started(order);
    await api("Planner", "PATCH", `${routes()}/${id}`, {
      version: (await read(id)).pm.version,
      checkpoints: [stop(pump), stop(fan)],
    });
    await sweep(21);
    assert.equal((await read(id)).outcomes[0].outcome, "overdue");
    const [atPump] = await checkpointIds(order);
    await decide("Technician", order, atPump as string, { status: "done" });
    await move("Technician", order, "complete", "in_progress");
    await sweep(26);
    const next = await orderOf(id);
    assert.notEqual(next, order);
    assert.deepEqual(
      (await checklist(next)).checkpoints.map((c: Answer) => c.asset_id),
      [pump.id, fan.id],
    );
  });

  it("cancels the open order and records it paused when the applied stops are all paused", async () => {
    clock = date(6);
    const line = await place("Line 16");
    const pump = await asset("Line 16 pump", line.id);
    const fan = await asset("Line 16 fan", line.id);
    const id = (await makeRoute(line.id, [stop(pump)])).pm.id;
    const order = await orderOf(id);
    await setState(fan, "in_service", "out_of_service", 7);
    const edited = await api("Planner", "PATCH", `${routes()}/${id}`, {
      version: (await read(id)).pm.version,
      checkpoints: [stop(fan)],
    });
    await api("Planner", "POST", `${pmPath(id)}/apply`, {
      pm_version: edited.version.number,
      work_order_id: order,
    });
    const paused = await read(id);
    assert.equal(paused.open_work_order, null);
    assert.deepEqual(
      paused.outcomes.map((o: Answer) => [o.due_on, o.outcome]),
      [[on(10), "paused"]],
    );
    const cancelled = await h.pool.query(
      `SELECT w.status, e.reason_message_key FROM work_order w
       JOIN work_order_event e ON e.work_order_id = w.id AND e.kind = 'cancelled'
       WHERE w.id = $1`,
      [order],
    );
    assert.deepEqual(cancelled.rows, [
      {
        status: "cancelled",
        reason_message_key: "session.records.routePaused",
      },
    ]);
    await setState(fan, "out_of_service", "in_service", 12);
    await sweep(16);
    assert.notEqual(await orderOf(id), order);
  });

  it("goes on with its new stops when every old one is Retired while the order is open", async () => {
    clock = date(6);
    const line = await place("Line 17");
    const pump = await asset("Line 17 pump", line.id);
    const fan = await asset("Line 17 fan", line.id);
    const id = (await makeRoute(line.id, [stop(pump)])).pm.id;
    const order = await orderOf(id);
    await api("Planner", "PATCH", `${routes()}/${id}`, {
      version: (await read(id)).pm.version,
      checkpoints: [stop(fan)],
    });
    await retire(pump, 7);

    const page = await read(id);
    assert.equal(page.open_work_order, null);
    assert.equal(page.pm.state, "on");
    assert.deepEqual(
      page.outcomes.map((o: Answer) => [o.due_on, o.outcome]),
      [[on(10), "paused"]],
    );
    const cancelled = await h.pool.query(
      `SELECT w.status, e.reason FROM work_order w
       JOIN work_order_event e ON e.work_order_id = w.id AND e.kind = 'cancelled'
       WHERE w.id = $1`,
      [order],
    );
    assert.deepEqual(cancelled.rows, [
      { status: "cancelled", reason: "Asset retired" },
    ]);
    await sweep(16);
    const next = await orderOf(id);
    assert.notEqual(next, order);
    assert.deepEqual(
      (await checklist(next)).checkpoints.map((c: Answer) => c.asset_id),
      [fan.id],
    );

    // With every stop it holds Retired, the route ends.
    await retire(fan, 17);
    const ended = await read(id);
    assert.equal(ended.pm.state, "ended");
    assert.equal(ended.open_work_order, null);
  });

  it("does not count a reading that waits for review as a stop's required reading until it is released", async () => {
    clock = date(6);
    const line = await place("Line 17");
    const pump = await asset("Line 17 pump", line.id);
    const hours = await meter(pump);
    const id = (
      await makeRoute(line.id, [
        stop(pump, { readings: [{ meter_id: hours.id, required: true }] }),
      ])
    ).pm.id;
    const order = await orderOf(id);
    await started(order);
    const [atPump] = await checkpointIds(order);
    const reading = randomUUID();
    await withActor(h.pool, person("Technician"), (tx) =>
      tx.client.query(
        `INSERT INTO meter_reading
           (id, site_id, meter_id, work_order_id, value, source, recorded_at, held)
         VALUES ($1, $2, $3, $4, 1200, 'route_checkpoint', $5, true)`,
        [reading, site, hours.id, order, date(6)],
      ),
    );
    const refused = await decide(
      "Technician",
      order,
      atPump as string,
      { status: "done" },
      409,
    );
    assert.equal(refused.error, "checkpoint_incomplete");
    await withActor(h.pool, person("Supervisor"), (tx) =>
      tx.client.query(
        `INSERT INTO meter_decision (site_id, meter_id, reading_id, kind, effective_at)
         VALUES ($1, $2, $3, 'release', $4)`,
        [site, hours.id, reading, date(6)],
      ),
    );
    await decide("Technician", order, atPump as string, { status: "done" });
  });

  it("scores each checkpoint apart: an early and a late one in one cycle, from what the API returns", async () => {
    clock = date(6);
    const line = await place("Line 12");
    const pump = await asset("Line 12 pump", line.id);
    const gearbox = await asset("Line 12 gearbox", line.id);
    const id = (await makeRoute(line.id, [stop(pump), stop(gearbox)])).pm.id;
    const order = await orderOf(id);
    const [atPump, atGearbox] = (await checkpointIds(order)) as [
      string,
      string,
    ];
    await started(order);
    for (const [checkpoint, day] of [
      [atPump, 7],
      [atGearbox, 14],
    ] as const)
      applied(
        await push("Technician", {
          table: "checkpoint_result",
          record_id: randomUUID(),
          op: "create",
          made_at: date(day).toISOString(),
          fields: {
            work_order_id: order,
            checkpoint_id: checkpoint,
            status: "done",
            recorded_at: date(day).toISOString(),
          },
        }),
      );
    clock = date(14);
    await move("Technician", order, "complete", "in_progress");
    const { outcomes } = await read(id);
    const records = outcomes.map(routeCycleRecordOf);
    assert.equal(pmCompliance(records, pump.id).early, 1);
    assert.equal(pmCompliance(records, pump.id).late, 0);
    assert.equal(pmCompliance(records, gearbox.id).late, 1);
    assert.equal(pmCompliance(records, gearbox.id).early, 0);
    assert.equal(outcomes[0].counts.early, 1);
    assert.equal(outcomes[0].counts.late, 1);
  });

  it("scores a weekly route's stops on one day each side of the due day (PM rule 7, #1042)", async () => {
    clock = date(6);
    const line = await place("Line 13");
    const stops = [
      { of: await asset("Line 13 pump", line.id), day: 6, outcome: "on_time" },
      { of: await asset("Line 13 fan", line.id), day: 8, outcome: "on_time" },
      { of: await asset("Line 13 motor", line.id), day: 9, outcome: "late" },
    ];
    const id = (
      await makeRoute(
        line.id,
        stops.map((s) => stop(s.of)),
        { interval_days: 7 },
      )
    ).pm.id;
    const order = await orderOf(id);
    const { pm } = (await api("Viewer", "GET", `/api/work-orders/${order}`))
      .work_order;
    assert.deepEqual([pm.on_time_from, pm.on_time_through], [on(6), on(8)]);
    const checkpoints = await checkpointIds(order);
    await started(order);
    for (const [i, s] of stops.entries()) {
      clock = date(s.day);
      await decide("Technician", order, checkpoints[i] as string, {
        status: "done",
        recorded_at: date(s.day).toISOString(),
      });
    }
    await move("Technician", order, "complete", "in_progress");
    const { outcomes } = await read(id);
    assert.equal(outcomes[0].outcome, "late");
    const scored = routeCycleRecordOf(outcomes[0]).checkpoints;
    assert.deepEqual(
      stops.map((s) => scored.find((c) => c.asset_id === s.of.id)?.outcome),
      stops.map((s) => s.outcome),
    );
  });

  it("skips a cycle, switches off and on and raises now as an asset PM does, and shows who skipped and why", async () => {
    clock = date(6);
    const line = await place("Line 13");
    const pump = await asset("Line 13 pump", line.id);
    const id = (await makeRoute(line.id, [stop(pump)])).pm.id;
    const order = await orderOf(id);
    await api("Team lead", "POST", `${pmPath(id)}/skip`, {
      kind: "skip",
      cycle_index: 1,
      reason: "Shutdown week",
    });
    assert.equal(
      (await api("Viewer", "GET", `/api/work-orders/${order}`)).work_order
        .status,
      "cancelled",
    );
    const skipped = (await read(id)).outcomes[0];
    assert.equal(skipped.outcome, "skipped");
    assert.equal(skipped.reason, "Shutdown week");
    assert.equal(skipped.skipped_by, person("Team lead"));
    assert.equal(skipped.skipped_by_name, "Sample Team lead");
    const listed = (await api("Viewer", "GET", routes())).routes.find(
      (r: Answer) => r.id === id,
    );
    assert.equal(listed.last_outcome.skipped_by_name, "Sample Team lead");

    const off = await api("Planner", "POST", `${pmPath(id)}/switch-off`, {
      reason: "Line idle for the season",
    });
    assert.equal(off.pm.switched_off, true);
    assert.equal((await read(id)).pm.state, "switched_off");
    const on_ = await api("Manager", "POST", `${pmPath(id)}/switch-on`);
    assert.equal(on_.pm.switched_off, false);
    const raise = (status?: number) =>
      api("Planner", "POST", `${pmPath(id)}/raise`, undefined, status);
    assert.equal((await raise(409)).error, "pm_not_overdue_for_completion");

    // PM rule 9: a route last done more than one interval ago can be raised early.
    await sweep(16);
    const second = await orderOf(id);
    assert.notEqual(second, order);
    await started(second);
    const [atPump] = (await checkpointIds(second)) as [string];
    await decide("Technician", second, atPump, { status: "done" });
    await move("Technician", second, "complete", "in_progress");
    await api("Planner", "POST", `${pmPath(id)}/switch-off`, {
      reason: "Line idle again",
    });
    clock = date(31);
    await api("Manager", "POST", `${pmPath(id)}/switch-on`);
    assert.equal((await read(id)).open_work_order, null);
    await raise();
    const raised = await orderOf(id);
    assert.notEqual(raised, second);
    assert.equal((await checkpointIds(raised)).length, 1);
  });

  it("refuses Complete with a stop undecided the same from the API and phone sync, and takes every write of it back", async () => {
    clock = date(6);
    const line = await place("Line 18");
    const pump = await asset("Line 18 pump", line.id);
    const fan = await asset("Line 18 fan", line.id);
    const id = (await makeRoute(line.id, [stop(pump), stop(fan)])).pm.id;
    const order = await orderOf(id);
    const [atPump, atFan] = (await checkpointIds(order)) as [string, string];
    await started(order);
    await decide("Technician", order, atPump, { status: "done" });
    const stored = async () =>
      (
        await h.pool.query(
          `SELECT to_jsonb(w) AS work_order, to_jsonb(p) AS pm,
             (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM work_order_time t
               WHERE t.work_order_id = w.id) AS time,
             (SELECT count(*)::int FROM work_order_event e WHERE e.work_order_id = w.id) AS events,
             (SELECT count(*)::int FROM pm_cycle_outcome o WHERE o.pm_id = p.id) AS outcomes
           FROM work_order w JOIN pm p ON p.id = w.pm_id WHERE w.id = $1`,
          [order],
        )
      ).rows[0];
    const was = await stored();
    assert.equal(was.work_order.status, "in_progress");
    const complete = () =>
      push("Technician", {
        table: "work_order",
        record_id: order,
        op: "command",
        fields: { kind: "complete", from: "in_progress" },
      });

    assert.equal(
      (await move("Technician", order, "complete", "in_progress", 409)).error,
      "work_order_checkpoints_undecided",
    );
    assert.deepEqual(await stored(), was);
    const refused = await complete();
    assert.equal(refused.outcome, "refused", JSON.stringify(refused));
    assert.deepEqual(
      refused.outcome === "refused" && [refused.reason, refused.detail],
      ["invalid", "work_order_checkpoints_undecided"],
    );
    assert.deepEqual(await stored(), was);

    await decide("Technician", order, atFan, { status: "done" });
    applied(await complete());
    assert.equal((await stored()).work_order.status, "complete");
  });

  it("leaves every Complete to applyWorkOrderCommand, where the PM engine judges the stops", () => {
    const src = new URL("../src/", import.meta.url);
    const writes: string[] = [];
    for (const file of readdirSync(src).filter((f) => f.endsWith(".ts"))) {
      const code = readFileSync(new URL(file, src), "utf8");
      for (const call of code.matchAll(
        /(?:updateRecord\(\s*\w+,\s*"work_order",|UPDATE work_order\s)[^;]*/g,
      )) {
        const status = /\bstatus\s*[:=]\s*([^,}\s]+)/.exec(call[0]);
        if (status) writes.push(`${file} ${status[1]}`);
      }
    }
    // `step.to` is the move `applyWorkOrderCommand` was given; a hold ends at
    // the status it began from, which is never Complete.
    assert.deepEqual(writes.sort(), [
      'close-out.ts "closed"',
      'work-order-time.ts "on_hold"',
      "work-order-time.ts open.from_status",
      "work-order-time.ts open.from_status",
      'work-orders.ts "cancelled"',
      "work-orders.ts step.to",
    ]);
  });

  it("completes a route whose stops with steps were all skipped, where the work type needs a checklist", async () => {
    clock = date(6);
    const rule = { close_automatically: false };
    await closeOutRuleAt(h.appPool, site, "preventive", {
      ...rule,
      required: ["checklist"],
    });
    try {
      const line = await place("Line 9");
      const pump = await asset("Line 9 pump", line.id);
      const fan = await asset("Line 9 fan", line.id);
      const { pm } = await makeRoute(line.id, [
        stop(pump, { checklist: [step("Guard fitted")] }),
        stop(fan),
      ]);
      const order = await orderOf(pm.id);
      await started(order);
      const [atPump, atFan] = await checkpointIds(order);
      await decide("Technician", order, atPump as string, {
        status: "skipped",
        reason: "Guard locked, no key on shift",
      });
      await decide("Technician", order, atFan as string, { status: "done" });
      await move("Technician", order, "complete", "in_progress");
    } finally {
      await closeOutRuleAt(h.appPool, site, "preventive", {
        ...rule,
        required: [],
      });
    }
  });

  /** Hum's own rule for Preventive work, or its automatic Close, for one test. */
  async function underDefault(
    close_automatically: boolean,
    body: () => Promise<void>,
  ) {
    const { required } = DEFAULT_CLOSE_OUT_RULES.preventive;
    assert.deepEqual([...required].sort(), ["checklist", "time"]);
    await closeOutRuleAt(h.appPool, site, "preventive", {
      required,
      close_automatically,
    });
    try {
      await body();
    } finally {
      await closeOutRuleAt(h.appPool, site, "preventive", {
        required: [],
        close_automatically: false,
      });
    }
  }

  /** A started route of two stops with no steps: a pump with a required reading and a bare fan. */
  async function readingsOnly(name: string) {
    clock = date(6);
    const line = await place(name);
    const pump = await asset(`${name} pump`, line.id);
    const fan = await asset(`${name} fan`, line.id);
    const hours = await meter(pump);
    const { pm } = await makeRoute(line.id, [
      stop(pump, { readings: [{ meter_id: hours.id, required: true }] }),
      stop(fan),
    ]);
    const order = await orderOf(pm.id);
    await started(order);
    assert.deepEqual((await checklist(order)).steps, []);
    const [atPump, atFan] = (await checkpointIds(order)) as [string, string];
    return { order, atPump, atFan, hours: hours.id as string };
  }

  type Walk = Awaited<ReturnType<typeof readingsOnly>>;

  /** What the phone sends for the walk: the reading, then the stop done. */
  async function readPump(w: Walk, offline: Partial<Change> = {}) {
    applied(
      await push("Technician", {
        table: "meter_reading",
        record_id: randomUUID(),
        op: "create",
        ...offline,
        fields: {
          meter_id: w.hours,
          work_order_id: w.order,
          value: 1200,
          source: "typed",
        },
      }),
    );
    applied(
      await push("Technician", {
        table: "checkpoint_result",
        record_id: randomUUID(),
        op: "create",
        ...offline,
        fields: {
          work_order_id: w.order,
          checkpoint_id: w.atPump,
          status: "done",
        },
      }),
    );
  }

  const skipFan = (w: Walk) =>
    decide("Technician", w.order, w.atFan, {
      status: "skipped",
      reason: "Guard locked, no key on shift",
    });

  const hour = (n: number) =>
    new Date(clock.getTime() + n * 3_600_000).toISOString();
  const worked = () => ({
    kind: "manual",
    started_at: hour(-2),
    ended_at: hour(-1),
  });
  const logTime = (order: string) =>
    api("Technician", "POST", `/api/work-orders/${order}/time`, worked(), 201);
  const statusOf = async (order: string) =>
    (await h.pool.query("SELECT status FROM work_order WHERE id = $1", [order]))
      .rows[0]?.status;

  /** What the database's own close-out gate says, apart from the server's. */
  const gateOf = async (order: string) =>
    (
      await h.pool.query(
        "SELECT hum_closeout_refusal(w) AS refusal FROM work_order w WHERE id = $1",
        [order],
      )
    ).rows[0]?.refusal;

  const pushComplete = (order: string, offline: Partial<Change> = {}) =>
    push("Technician", {
      table: "work_order",
      record_id: order,
      op: "command",
      ...offline,
      fields: { kind: "complete", from: "in_progress" },
    });

  /** Complete is refused with this on web's path and on the phone's. */
  async function refusesComplete(order: string, error: string) {
    assert.equal(
      (await move("Technician", order, "complete", "in_progress", 409)).error,
      error,
    );
    const sent = await pushComplete(order);
    assert.deepEqual(
      sent.outcome === "refused" && [sent.reason, sent.detail],
      ["invalid", error],
      JSON.stringify(sent),
    );
    assert.equal(await statusOf(order), "in_progress");
  }

  const requiredStep = (order: string) =>
    withActor(h.appPool, person("Planner"), (tx) =>
      createRecord(tx, "checklist_step", {
        site_id: site,
        work_order_id: order,
        position: 1,
        kind: "pass_fail",
        title: "Area left clean",
        required: true,
      }),
    );

  it("completes and closes a route with only meter readings under Hum's default close-out (WO rule 11)", () =>
    underDefault(false, async () => {
      const w = await readingsOnly("Line 31");
      await readPump(w);
      await skipFan(w);
      await logTime(w.order);
      await move("Technician", w.order, "complete", "in_progress");
      assert.equal(await statusOf(w.order), "complete");
      await move("Supervisor", w.order, "close", "complete");
      assert.equal(await statusOf(w.order), "closed");
    }));

  it("completes that route from a phone that walked it offline and sent it later", () =>
    underDefault(false, async () => {
      const w = await readingsOnly("Line 32");
      const offline = { made_at: hour(-1), made_offline: true };
      await readPump(w, offline);
      applied(
        await push("Technician", {
          table: "checkpoint_result",
          record_id: randomUUID(),
          op: "create",
          ...offline,
          fields: {
            work_order_id: w.order,
            checkpoint_id: w.atFan,
            status: "skipped",
            reason: "Guard locked, no key on shift",
          },
        }),
      );
      applied(
        await push("Technician", {
          table: "work_order_time",
          record_id: randomUUID(),
          op: "create",
          ...offline,
          fields: {
            work_order_id: w.order,
            person_id: person("Technician"),
            ...worked(),
          },
        }),
      );
      applied(await pushComplete(w.order, offline));
      assert.equal(await statusOf(w.order), "complete");
    }));

  it("closes that route by itself where the site has that on", () =>
    underDefault(true, async () => {
      const w = await readingsOnly("Line 33");
      await readPump(w);
      await skipFan(w);
      await logTime(w.order);
      await move("Technician", w.order, "complete", "in_progress");
      assert.equal(await statusOf(w.order), "closed");
    }));

  it("still refuses that route with no time, a stop undecided or a blank required step", () =>
    underDefault(false, async () => {
      const w = await readingsOnly("Line 34");
      const refused = (error: string) => refusesComplete(w.order, error);
      await readPump(w);
      assert.equal(await gateOf(w.order), "work_order_closeout_incomplete");
      await refused("work_order_closeout_incomplete");
      await logTime(w.order);
      assert.equal(await gateOf(w.order), null);
      await refused("work_order_checkpoints_undecided");
      await skipFan(w);
      const added = await requiredStep(w.order);
      assert.equal(await gateOf(w.order), "work_order_closeout_incomplete");
      await refused("work_order_closeout_incomplete");
      applied(
        await push("Technician", {
          table: "checklist_result",
          record_id: randomUUID(),
          op: "create",
          fields: {
            work_order_id: w.order,
            step_id: added.id,
            outcome: "pass",
          },
        }),
      );
      await move("Technician", w.order, "complete", "in_progress");
    }));

  /** A started work order from an asset PM with no steps. */
  async function bareAssetPm(name: string) {
    clock = date(6);
    const line = await place(name);
    const pump = await asset(`${name} pump`, line.id);
    const made = await api(
      "Planner",
      "POST",
      `/api/sites/${site}/pms`,
      {
        asset_id: pump.id,
        title: "Grease the bearings",
        interval_days: 10,
        start_on: on(0),
        lead_days: 4,
      },
      201,
    );
    const [row] = (
      await h.pool.query("SELECT id FROM work_order WHERE pm_id = $1", [
        made.pm.id,
      ])
    ).rows;
    const order = row?.id as string;
    assert.ok(order, "the asset PM has a work order");
    await started(order);
    assert.deepEqual((await checklist(order)).steps, []);
    return order;
  }

  it("completes and closes an asset PM with no steps once time is recorded (WO rule 11)", () =>
    underDefault(false, async () => {
      const order = await bareAssetPm("Line 35");
      await logTime(order);
      assert.equal(await gateOf(order), null);
      await move("Technician", order, "complete", "in_progress");
      assert.equal(await statusOf(order), "complete");
      await move("Supervisor", order, "close", "complete");
      assert.equal(await statusOf(order), "closed");
    }));

  it("completes that asset PM from a phone that did it offline and sent it later", () =>
    underDefault(false, async () => {
      const order = await bareAssetPm("Line 36");
      const offline = { made_at: hour(-1), made_offline: true };
      applied(
        await push("Technician", {
          table: "work_order_time",
          record_id: randomUUID(),
          op: "create",
          ...offline,
          fields: {
            work_order_id: order,
            person_id: person("Technician"),
            ...worked(),
          },
        }),
      );
      applied(await pushComplete(order, offline));
      assert.equal(await statusOf(order), "complete");
    }));

  it("closes that asset PM by itself where the site has that on", () =>
    underDefault(true, async () => {
      const order = await bareAssetPm("Line 37");
      await logTime(order);
      await move("Technician", order, "complete", "in_progress");
      assert.equal(await statusOf(order), "closed");
    }));

  it("still refuses that asset PM with no time or a blank required step", () =>
    underDefault(false, async () => {
      const order = await bareAssetPm("Line 38");
      assert.equal(await gateOf(order), "work_order_closeout_incomplete");
      await refusesComplete(order, "work_order_closeout_incomplete");
      await logTime(order);
      await requiredStep(order);
      assert.equal(await gateOf(order), "work_order_closeout_incomplete");
      await refusesComplete(order, "work_order_closeout_incomplete");
    }));

  it("still refuses Preventive and Inspection work made by hand with no checklist", async () => {
    for (const work_type of ["preventive", "inspection"] as const) {
      assert.ok(
        DEFAULT_CLOSE_OUT_RULES[work_type].required.includes("checklist"),
      );
      await closeOutRuleAt(
        h.appPool,
        site,
        work_type,
        DEFAULT_CLOSE_OUT_RULES[work_type],
      );
      try {
        clock = date(6);
        const line = await place(`Line 39 ${work_type}`);
        const pump = await asset(`Line 39 ${work_type} pump`, line.id);
        const made = await api(
          "Planner",
          "POST",
          `/api/sites/${site}/work-orders`,
          {
            asset_id: pump.id,
            location_id: null,
            title: "Grease the bearings",
            work_type,
            sub_type_id: null,
            description: null,
            estimated_hours: 1,
            urgency: "normal",
          },
          201,
        );
        const order = made.work_order.id as string;
        await started(order);
        await logTime(order);
        assert.equal(await gateOf(order), "work_order_closeout_no_checklist");
        await refusesComplete(order, "work_order_closeout_no_checklist");
      } finally {
        await closeOutRuleAt(h.appPool, site, work_type, {
          required: [],
          close_automatically: false,
        });
      }
    }
  });

  it("completes a reopened order again, its stops as they were decided", async () => {
    clock = date(6);
    const line = await place("Line 19");
    const pump = await asset("Line 19 pump", line.id);
    const fan = await asset("Line 19 fan", line.id);
    const id = (await makeRoute(line.id, [stop(pump), stop(fan)])).pm.id;
    const order = await orderOf(id);
    const [atPump] = (await checkpointIds(order)) as [string, string];
    await started(order);
    await setState(fan, "in_service", "out_of_service", 7);
    await decide("Technician", order, atPump, { status: "done" });
    await move("Technician", order, "complete", "in_progress");
    const outcomes = (await read(id)).outcomes;
    await move("Supervisor", order, "close", "complete");
    await api("Supervisor", "POST", `/api/work-orders/${order}/reopen`, {
      from: "closed",
      reason: "Wrong filter noted",
    });

    // The fan is back, but this order's cycle has ended: its stop stays left out.
    await setState(fan, "out_of_service", "in_service", 8);
    assert.deepEqual(await undecided(order), []);
    assert.deepEqual(
      (await checklist(order)).checkpoints.map((c: Answer) => c.state),
      ["active", "left_out"],
    );
    await move("Technician", order, "complete", "in_progress");
    assert.deepEqual(await undecided(order), []);
    assert.deepEqual((await read(id)).outcomes, outcomes);
  });

  // Hum's own steps reach neither state: results are add-only and a stop is
  // frozen once its cycle ends, and an order ends with the PM's open cycle.
  // Both are made in the database here, as a wrong repair there could.
  for (const gone of ["a reopened order", "no open cycle", "another cycle"])
    it(`asks the engine's stop rule on a Complete that ends no cycle: ${gone}`, async () => {
      clock = date(6);
      const line = await place(`Line 23 ${gone}`);
      const pump = await asset("Line 23 pump", line.id);
      const fan = await asset("Line 23 fan", line.id);
      const id = (await makeRoute(line.id, [stop(pump), stop(fan)])).pm.id;
      const order = await orderOf(id);
      const [atPump, atFan] = (await checkpointIds(order)) as [string, string];
      await started(order);
      await decide("Technician", order, atPump, { status: "done" });
      if (gone === "a reopened order") {
        await decide("Technician", order, atFan, { status: "done" });
        await move("Technician", order, "complete", "in_progress");
        await move("Supervisor", order, "close", "complete");
        await api("Supervisor", "POST", `/api/work-orders/${order}/reopen`, {
          from: "closed",
          reason: "Wrong filter noted",
        });
      }
      if (gone === "a reopened order")
        await repair("DELETE FROM checkpoint_result WHERE checkpoint_id = $1", [
          atFan,
        ]);
      else
        await repair(
          `UPDATE pm SET schedule = CASE WHEN $2 THEN jsonb_set(schedule, '{open}', 'null')
             ELSE jsonb_set(schedule, '{open,cycle}', '7') END WHERE id = $1`,
          [id, gone === "no open cycle"],
        );
      const kept = async () =>
        (
          await h.pool.query(
            `SELECT to_jsonb(w) AS work_order, p.schedule,
               (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.cycle_index)
                 FROM pm_cycle_outcome o WHERE o.pm_id = p.id) AS outcomes
             FROM work_order w JOIN pm p ON p.id = w.pm_id WHERE w.id = $1`,
            [order],
          )
        ).rows[0];
      const was = await kept();
      const complete = () =>
        push("Technician", {
          table: "work_order",
          record_id: order,
          op: "command",
          fields: { kind: "complete", from: "in_progress" },
        });

      assert.equal((await undecided(order)).length, 1);
      assert.equal(
        (await move("Technician", order, "complete", "in_progress", 409)).error,
        "work_order_checkpoints_undecided",
      );
      const refused = await complete();
      assert.deepEqual(
        refused.outcome === "refused" && [refused.reason, refused.detail],
        ["invalid", "work_order_checkpoints_undecided"],
      );
      assert.deepEqual(await kept(), was);

      await decide("Technician", order, atFan, {
        status: "skipped",
        reason: "Guard locked",
      });
      applied(await complete());
      const after = await kept();
      assert.equal(after.work_order.status, "complete");
      assert.deepEqual(
        [after.schedule, after.outcomes],
        [was.schedule, was.outcomes],
      );
      // Out of the later tests' sweeps.
      await repair("UPDATE pm SET deleted_at = now() WHERE id = $1", [id]);
    });

  it("holds a phone's late Complete to the stops as they are when it reaches Hum, and ends the cycle on its own day", async () => {
    clock = date(6);
    const line = await place("Line 24");
    const pump = await asset("Line 24 pump", line.id);
    const fan = await asset("Line 24 fan", line.id);
    const id = (await makeRoute(line.id, [stop(pump), stop(fan)])).pm.id;
    const order = await orderOf(id);
    const [atPump, atFan] = (await checkpointIds(order)) as [string, string];
    await started(order);
    await setState(fan, "in_service", "out_of_service", 7);
    await decide("Technician", order, atPump, {
      status: "done",
      recorded_at: date(8).toISOString(),
    });
    // The phone completes on day 8, offline; the fan returns before it syncs.
    await setState(fan, "out_of_service", "in_service", 9);
    const late = () =>
      push("Technician", {
        table: "work_order",
        record_id: order,
        op: "command",
        fields: { kind: "complete", from: "in_progress" },
        made_at: date(8).toISOString(),
        made_offline: true,
      });
    clock = date(12);
    const refused = await late();
    assert.deepEqual(
      refused.outcome === "refused" && [refused.reason, refused.detail],
      ["invalid", "work_order_checkpoints_undecided"],
      JSON.stringify(refused),
    );
    assert.deepEqual((await read(id)).outcomes, []);
    await decide("Technician", order, atFan, {
      status: "done",
      recorded_at: date(12).toISOString(),
    });
    applied(await late());
    const [outcome, ...more] = (await read(id)).outcomes;
    assert.deepEqual(more, []);
    assert.equal(outcome.ended_on, on(8));
    assert.equal(outcome.work_order_id, order);
  });

  for (const first of ["Complete", "the stop's change"] as const)
    for (const change of ["paused", "Retired"] as const)
      it(`never leaves a Complete order with an undecided active stop when Complete and a stop's change arrive together: ${change === "paused" ? "its paused asset returns" : "its asset is Retired"}, ${first} first`, async () => {
        clock = date(6);
        const line = await place("Line 20");
        const pump = await asset("Line 20 pump", line.id);
        const fan = await asset("Line 20 fan", line.id);
        const id = (await makeRoute(line.id, [stop(pump), stop(fan)])).pm.id;
        const order = await orderOf(id);
        const [atPump] = (await checkpointIds(order)) as [string, string];
        await started(order);
        await decide("Technician", order, atPump, { status: "done" });
        clock = date(7);
        if (change === "paused")
          await setState(fan, "in_service", "out_of_service", 7);

        const complete = () =>
          raw("Technician", `/api/work-orders/${order}/complete`, {
            from: "in_progress",
          });
        const other = () =>
          change === "paused"
            ? raw("Planner", `/api/assets/${fan.id}/state`, {
                from: "out_of_service",
                to: "in_service",
              })
            : raw("Admin", `/api/assets/${fan.id}/retire`, {
                reason: "Scrapped",
                children: "move_up",
                child_ids: [],
              });
        const answers = await queued(
          order,
          first === "Complete" ? [complete, other] : [other, complete],
        );
        const [completed, changed] =
          first === "Complete" ? answers : [...answers].reverse();
        assert.equal(changed?.status, 200, JSON.stringify(changed));
        // The fan's stop held Complete only while it was active.
        const held = (change === "paused") === (first !== "Complete");
        assert.equal(completed?.status, held ? 409 : 200);
        if (held)
          assert.equal(
            completed?.body.error,
            "work_order_checkpoints_undecided",
          );
        const status = (await api("Viewer", "GET", `/api/work-orders/${order}`))
          .work_order.status;
        assert.equal(status, held ? "in_progress" : "complete");
        if (status === "complete") assert.deepEqual(await undecided(order), []);
      });

  it("counts a stop's result that reaches Hum with Complete, whichever is first", async () => {
    for (const first of ["Complete", "the result"]) {
      clock = date(6);
      const line = await place(`Line 21 ${first}`);
      const pump = await asset("Line 21 pump", line.id);
      const id = (await makeRoute(line.id, [stop(pump)])).pm.id;
      const order = await orderOf(id);
      const [atPump] = (await checkpointIds(order)) as [string];
      await started(order);
      const complete = () =>
        raw("Technician", `/api/work-orders/${order}/complete`, {
          from: "in_progress",
        });
      const result = () =>
        raw("Technician", `/api/work-orders/${order}/checkpoints/results`, {
          id: randomUUID(),
          checkpoint_id: atPump,
          status: "done",
        });
      const answers = await queued(
        order,
        first === "Complete" ? [complete, result] : [result, complete],
      );
      assert.deepEqual(
        answers.map((a) => a.status),
        first === "Complete" ? [409, 201] : [201, 200],
      );
      assert.deepEqual(await undecided(order), []);
    }
  });

  it("ends when its last asset is Retired before its first cycle, started or still switched off from an import", async () => {
    clock = date(6);
    const line = await place("Line 22");
    const pump = await asset("Line 22 pump", line.id);
    const fan = await asset("Line 22 fan", line.id);
    const later = await makeRoute(line.id, [stop(pump), stop(fan)], {
      start_on: on(30),
    });
    assert.equal(later.pm.open_due_on, null);
    const imported = await withActor(h.appPool, h.admin, async (tx) => {
      await tx.client.query("SELECT set_config('hum.source', 'import', true)");
      return createRecord(tx, "pm", {
        site_id: site,
        kind: "route",
        location_id: line.id,
        title: "Imported round",
        mode: "fixed",
        interval_days: 10,
        start_on: on(0),
        lead_days: 4,
        checkpoints: JSON.stringify([
          { asset_id: pump.id, checklist: [], readings: [] },
          { asset_id: fan.id, checklist: [], readings: [] },
        ]),
      });
    });
    const ids = [later.pm.id as string, imported.id];
    const shown = async () =>
      Promise.all(
        ids.map(async (id) => {
          const { pm } = await read(id);
          return [pm.state, pm.asset_state];
        }),
      );
    assert.deepEqual(await shown(), [
      ["on", "in_service"],
      ["switched_off", "in_service"],
    ]);
    await setState(pump, "in_service", "out_of_service", 6);
    await setState(fan, "in_service", "in_storage", 6);
    assert.deepEqual(await shown(), [
      ["paused", "in_storage"],
      ["paused", "in_storage"],
    ]);
    await retire(pump, 6);
    assert.deepEqual(await shown(), [
      ["paused", "in_storage"],
      ["paused", "in_storage"],
    ]);
    await retire(fan, 6);
    assert.deepEqual(await shown(), [
      ["ended", "retired"],
      ["ended", "retired"],
    ]);
    await sweep(41);
    for (const id of ids) {
      const page = await read(id);
      assert.equal(page.open_work_order, null);
      assert.deepEqual(page.outcomes, []);
      for (const [path, body] of [
        ["switch-on", undefined],
        ["raise", undefined],
        ["skip", { kind: "skip", cycle_index: 1, reason: "Shutdown week" }],
      ] as const)
        assert.equal(
          (
            await api(
              path === "switch-on" ? "Manager" : "Planner",
              "POST",
              `${pmPath(id)}/${path}`,
              body,
              409,
            )
          ).error,
          "pm_asset_retired",
        );
    }
    await api("Admin", "POST", `/api/assets/${pump.id}/restore`, {
      reason: "Keep for spares",
    });
    for (const id of ids) assert.equal((await read(id)).pm.state, "ended");
  });
});
