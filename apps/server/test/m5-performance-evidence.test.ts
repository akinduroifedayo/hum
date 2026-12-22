import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import { dayIn } from "@hum/session";
import {
  parseSiteBreakdown,
  parseSitePerformance,
  SITE_MEASURES,
  type SiteFigure,
  type SiteFigureId,
  type SiteMeasure,
  siteExceptions,
} from "@hum/session/site-performance";
import { heldList, mayDo, rolesAt } from "../src/access.ts";
import { createLabourService } from "../src/labour.ts";
import { runPmSweep } from "../src/pms.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const HISTORY = "2025-04-01T00:00:00.000Z";
const CURRENT = "2025-06-30T12:00:00.000Z";
const PAST_ORDER = "2025-05-03T12:00:00.000Z";
const NEW_ORDER = "2025-06-03T12:00:00.000Z";
const at = (day: string, hour: string) => `${day}T${hour}:00:00.000Z`;

let clock = Date.parse(CURRENT);
let h: SyncHarness;
let site: string;
let manager: string;
let supervisor: string;
let planner: string;
let technician: string;
let pastOrder: string;
let newOrder: string;
let pm: string;
const currentPmJobs: string[] = [];
const tokens = new Map<string, string>();

const performancePath = (measure?: SiteMeasure) =>
  `/api/sites/${site}/performance${measure ? `/${measure}` : ""}`;

function request(person: string, path: string, method = "GET", body?: unknown) {
  const token = tokens.get(person);
  assert.ok(token);
  return h.app.request(path, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function ok(
  person: string,
  path: string,
  method = "GET",
  body?: unknown,
  status = 200,
) {
  const response = await request(person, path, method, body);
  const text = await response.text();
  assert.equal(response.status, status, `${method} ${path}: ${text}`);
  return JSON.parse(text) as unknown;
}

/** Stamp fixture history only. Readers and scoring still use production code. */
async function dateFixture(
  run: (client: import("pg").PoolClient) => Promise<void>,
) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await run(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function completePm(due: string, finished: string): Promise<string> {
  clock = Date.parse(at(due, "12"));
  await runPmSweep(h.appPool, new Date(clock));
  const path = `/api/sites/${site}/pms/${pm}`;
  const detail = (await ok(planner, path)) as {
    open_work_order: { id: string } | null;
  };
  assert.ok(detail.open_work_order, `PM order due ${due}`);
  const { id } = detail.open_work_order;
  clock = Date.parse(at(finished, "12"));
  const work = `/api/work-orders/${id}`;
  await ok(planner, work, "PATCH", { lead_id: technician, assignee_ids: [] });
  await ok(planner, `${work}/plan`, "POST", { from: "approved" });
  await readyToSchedule(h.appPool, planner, id);
  await ok(planner, `${work}/schedule`, "POST", { from: "planned" });
  await ok(technician, `${work}/start`, "POST", { from: "scheduled" });
  await ok(technician, `${work}/complete`, "POST", { from: "in_progress" });
  return id;
}

before(async () => {
  h = await startSyncHarness({ now: () => clock });
  manager = await h.person("Example Manager");
  supervisor = await h.person("Example Supervisor");
  planner = await h.person("Example Planner");
  technician = await h.person("Example Technician");
  site = (
    await h.createSite(
      "Example Performance Plant",
      [manager],
      ["Manager"],
      "UTC",
    )
  ).id;
  await noCloseOutRequired(h.appPool, site);
  const asset = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person_id, role] of [
      [supervisor, "Supervisor"],
      [planner, "Planner"],
      [technician, "Technician"],
    ])
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id,
        roles: [role],
      });
    const { id: location_id } = await createRecord(tx, "location", {
      site_id: site,
      name: "Example Line",
    });
    const old = await createRecord(tx, "asset", {
      site_id: site,
      location_id,
      name: "Example Former Filler",
    });
    const current = await createRecord(tx, "asset", {
      site_id: site,
      location_id,
      name: "Example Current Filler",
    });
    const order = (
      title: string,
      asset_id: string,
      date: string,
      estimated_hours: number,
    ) =>
      createRecord<RecordFields>(tx, "work_order", {
        site_id: site,
        asset_id,
        title,
        status: "approved",
        work_type: "corrective",
        lead_id: technician,
        urgency: "normal",
        priority: 3,
        target_from: date,
        finish_by: CURRENT,
        estimated_hours,
        planned_headcount: 1,
      });
    pastOrder = (await order("Example Seal Check", old.id, PAST_ORDER, 4)).id;
    newOrder = (await order("Example Drive Check", current.id, NEW_ORDER, 8))
      .id;
    for (const [asset_id, work_order_id, date, start, end] of [
      [old.id, pastOrder, "2025-05-10", "08", "10"],
      [old.id, pastOrder, "2025-05-11", "08", "12"],
      [current.id, newOrder, "2025-06-10", "08", "12"],
      [current.id, newOrder, "2025-06-11", "08", "14"],
    ] as const)
      await createRecord(tx, "asset_downtime", {
        site_id: site,
        asset_id,
        work_order_id,
        stopped_at: at(date, start),
        restarted_at: at(date, end),
      });
    await updateRecord(tx, "site", site, {
      pm_compliance_target: 100,
      time_to_repair_target_hours: 2.5,
      time_between_stops_target_hours: 25,
      backlog_count_limit: 1,
      backlog_hours_limit: 10,
      downtime_target_hours: 2.1,
      cost_target_monthly: "50.00",
    });
    return current.id;
  });
  for (const person of [manager, supervisor, planner, technician])
    tokens.set(person, (await h.signIn(person)).token);

  clock = Date.parse("2025-04-25T12:00:00.000Z");
  const made = (await ok(
    planner,
    `/api/sites/${site}/pms`,
    "POST",
    {
      asset_id: asset,
      title: "Example Filler Inspection",
      interval_days: 15,
      start_on: "2025-04-25",
      lead_days: 4,
    },
    201,
  )) as { pm: { id: string } };
  pm = made.pm.id;

  const labour = createLabourService({ pool: h.appPool });
  const rate = await labour.setRate(h.admin, site, {
    target: { kind: "site_default" },
    rate: "20.00",
    from: dayIn("UTC", new Date()),
  });
  assert.ok("rates" in rate, JSON.stringify(rate));
  await dateFixture(async (client) => {
    await client.query(
      `UPDATE audit_entry SET created_at = CASE record_id
         WHEN $3::uuid THEN $4::timestamptz
         WHEN $5::uuid THEN $6::timestamptz
         ELSE $2::timestamptz END WHERE site_id = $1`,
      [site, HISTORY, pastOrder, PAST_ORDER, newOrder, NEW_ORDER],
    );
    await client.query("UPDATE asset SET created_at = $2 WHERE site_id = $1", [
      site,
      HISTORY,
    ]);
    await client.query(
      "UPDATE pm_version SET created_at = $2 WHERE pm_id = $1",
      [pm, HISTORY],
    );
    await client.query(
      "UPDATE labour_rate SET effective_from = $2::date WHERE site_id = $1",
      [site, HISTORY],
    );
  });

  await completePm("2025-05-10", "2025-05-10");
  await completePm("2025-05-25", "2025-05-25");
  currentPmJobs.push(await completePm("2025-06-09", "2025-06-09"));
  currentPmJobs.push(await completePm("2025-06-24", "2025-06-28"));

  clock = Date.parse(CURRENT);
  for (const [id, day, stop] of [
    [pastOrder, "2025-05-12", "10"],
    [newOrder, "2025-06-12", "14"],
  ] as const)
    await ok(
      technician,
      `/api/work-orders/${id}/time`,
      "POST",
      {
        kind: "manual",
        started_at: at(day, "08"),
        ended_at: at(day, stop),
      },
      201,
    );
  for (const [day, amount] of [
    ["2025-05-12", "20.00"],
    ["2025-06-12", "30.00"],
  ] as const) {
    const id = randomUUID();
    const charged = await labour.addOtherCost(technician, pastOrder, {
      id,
      description: "Example tool hire",
      amount,
      category_key: "equipment_hire",
      receipt_media_id: null,
    });
    assert.ok("lines" in charged, JSON.stringify(charged));
    await dateFixture(async (client) => {
      await client.query(
        "UPDATE work_order_other_cost SET recorded_at = $2 WHERE id = $1",
        [id, at(day, "12")],
      );
    });
  }
});
after(() => h?.close());

const read = async (person: string) =>
  parseSitePerformance(await ok(person, performancePath()));

const drill = async (person: string, measure: SiteMeasure) =>
  parseSiteBreakdown(await ok(person, performancePath(measure)));

function figure(figures: readonly SiteFigure[], id: SiteFigureId) {
  const found = figures.find((item) => item.id === id);
  assert.ok(found?.state === "read", id);
  return found;
}

const rank = (figures: readonly SiteFigure[]) =>
  siteExceptions(figures).map(({ id }) => id);

it("reads and drills into six real measures for a Manager over both periods", async () => {
  const summary = await read(manager);
  assert.deepEqual(summary.range, { from: "2025-06-01", to: "2025-06-30" });
  assert.deepEqual(summary.comparison, {
    from: "2025-05-02",
    to: "2025-05-31",
  });
  const expected = [
    ["pm_compliance", 50, 100, -50, 100],
    ["time_to_repair", 5, 3, 2, 2.5],
    ["time_between_stops", 20, 22, -2, 25],
    ["backlog_count", 2, 1, 1, 1],
    ["backlog_hours", 12, 4, 8, 10],
    ["downtime", 10, 6, 4, 9],
    ["cost", 150, 60, 90, 50],
  ] as const;
  for (const [id, value, before, amount, applied] of expected)
    assert.partialDeepStrictEqual(
      figure(summary.figures, id),
      {
        value,
        change: { state: "changed", before, amount },
        target: { state: "off_target", applied },
      },
      id,
    );
  assert.deepEqual(rank(summary.figures), [
    "cost",
    "time_to_repair",
    "backlog_count",
    "pm_compliance",
    "time_between_stops",
    "backlog_hours",
    "downtime",
  ]);

  const jobs: Record<SiteMeasure, string[]> = {
    pm_compliance: currentPmJobs,
    time_to_repair: [newOrder],
    time_between_stops: [newOrder],
    backlog: [pastOrder, newOrder],
    downtime: [newOrder],
    cost: [pastOrder, newOrder],
  };
  for (const measure of SITE_MEASURES) {
    const evidence = await drill(manager, measure);
    assert.deepEqual(evidence.range, summary.range, measure);
    assert.deepEqual(evidence.comparison, summary.comparison, measure);
    assert.deepEqual(
      evidence.figures,
      evidence.figures.map(({ id }) => figure(summary.figures, id)),
      measure,
    );
    assert.ok(evidence.groups.length > 0, measure);
    assert.deepEqual(
      evidence.jobs.map(({ id }) => id).sort(),
      [...jobs[measure]].sort(),
      measure,
    );
  }
});

it("lets a Supervisor read evidence without labour, assignment or purchase decision rights", async () => {
  const held = await rolesAt(h.appPool, supervisor, site);
  assert.deepEqual(heldList(held), ["Supervisor"]);
  assert.equal(mayDo(held, "readSiteRecords"), true);
  assert.equal(mayDo(held, "planWorkOrders"), false);
  assert.equal(mayDo(held, "decidePurchases"), false);
  await ok(
    supervisor,
    `/api/work-orders/${newOrder}`,
    "PATCH",
    { lead_id: supervisor },
    403,
  );

  const [full, restricted] = await Promise.all([
    read(manager),
    read(supervisor),
  ]);
  const publicCost = figure(restricted.figures, "cost");
  assert.partialDeepStrictEqual(publicCost, {
    value: 30,
    change: { state: "changed", before: 20, amount: 10 },
    target: null,
    money: { currency: "EUR", excludes_labour: true },
  });
  assert.deepEqual(
    restricted.figures.filter(({ id }) => id !== "cost"),
    full.figures.filter(({ id }) => id !== "cost"),
  );
  assert.deepEqual(rank(restricted.figures), rank(full.figures).slice(1));
  const cost = await drill(supervisor, "cost");
  assert.deepEqual(cost.figures, [publicCost]);
  assert.deepEqual(
    cost.groups.map(({ key }) => key),
    ["other"],
  );
  assert.deepEqual(
    cost.jobs.map(({ id }) => id),
    [pastOrder],
  );
  for (const measure of ["pm_compliance", "backlog"] as const) {
    const evidence = await drill(supervisor, measure);
    assert.deepEqual(evidence, await drill(manager, measure));
  }
});
