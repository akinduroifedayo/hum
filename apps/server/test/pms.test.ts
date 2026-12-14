import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { AuditPage, Role } from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import pg from "pg";
import { dispatchEvents } from "../src/notifications.ts";
import { runPmSweep } from "../src/pms.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

let h: SyncHarness;
let site: string;
let other: string;
let clock: Date;
const date = (n: number) => new Date(Date.UTC(2026, 9, 1 + n, 12));
const on = (n: number) => date(n).toISOString().slice(0, 10);
const people = new Map<Role, { id: string; token: string }>();

// biome-ignore lint/suspicious/noExplicitAny: the helper exercises several HTTP response shapes
type Answer = Record<string, any>;

async function api(
  role: Role,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
) {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(role)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await res.json()) as Answer;
  assert.equal(res.status, status, JSON.stringify(data));
  return data;
}

const list = () => `/api/sites/${site}/pms`;
const path = (id: string) => `${list()}/${id}`;
const tolerance = () => `/api/sites/${site}/pm-tolerance`;

async function makeAsset(name: string, siteId = site) {
  return withActor(h.appPool, h.admin, async (tx) => {
    const location = await createRecord(tx, "location", {
      site_id: siteId,
      name,
    });
    return (
      await createRecord(tx, "asset", {
        site_id: siteId,
        location_id: location.id,
        name: "Sample Pump",
      })
    ).id;
  });
}

const inputs = (asset: string, overrides: Record<string, unknown> = {}) => ({
  asset_id: asset,
  title: "Inspect seals",
  interval_days: 10,
  start_on: on(0),
  lead_days: 4,
  ...overrides,
});

async function make(
  asset: string,
  overrides: Record<string, unknown> = {},
  role: Role = "Planner",
) {
  return api(role, "POST", list(), inputs(asset, overrides), 201);
}

async function sweep(day: number) {
  clock = date(day);
  return runPmSweep(h.appPool, clock);
}

async function orderOf(pm: string): Promise<string> {
  const detail = await api("Planner", "GET", path(pm));
  assert.ok(detail.open_work_order?.id);
  return detail.open_work_order.id;
}

async function move(
  id: string,
  kind: string,
  from: string,
  role: Role = "Planner",
  reason?: string,
) {
  return api(role, "POST", `/api/work-orders/${id}/${kind}`, {
    from,
    ...(reason && { reason }),
  });
}

async function start(id: string) {
  await move(id, "plan", "approved");
  await readyToSchedule(h.appPool, people.get("Planner")?.id ?? "", id);
  await move(id, "schedule", "planned");
  await move(id, "start", "scheduled", "Technician");
}

function change(
  table: string,
  recordId: string,
  fields: Change["fields"],
  day: number,
): Change {
  return {
    change_id: randomUUID(),
    table,
    record_id: recordId,
    site_id: site,
    op: "command",
    fields,
    base: {},
    made_at: date(day).toISOString(),
    made_offline: true,
  };
}

async function push(role: Role, entry: Change): Promise<Receipt> {
  return (await api(role, "POST", "/api/sync/push", { changes: [entry] }))
    .receipts[0];
}

before(async () => {
  clock = date(5);
  h = await startSyncHarness({ now: () => clock.getTime() });
  site = (await h.createSite("Sample Works", [])).id;
  other = (await h.createSite("Other Works", [])).id;
  await noCloseOutRequired(h.appPool, site);
  for (const role of [
    "Planner",
    "Team lead",
    "Supervisor",
    "Manager",
    "Admin",
    "Technician",
    "Viewer",
    "Requester",
  ] as const) {
    const id = await h.person(`Sample PM ${role}`);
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

it("authorizes each PM action, scopes site records and validates setup and tolerance", async () => {
  clock = date(5);
  const asset = await makeAsset("Setup");
  const otherAsset = await makeAsset("Setup", other);
  for (const role of [
    "Technician",
    "Team lead",
    "Viewer",
    "Requester",
  ] as const) {
    await api(
      role,
      "POST",
      list(),
      inputs(asset),
      role === "Requester" ? 404 : 403,
    );
  }
  await api("Planner", "POST", list(), inputs(otherAsset), 404);
  const invalid = await api(
    "Planner",
    "POST",
    list(),
    inputs(asset, { lead_days: 10 }),
    400,
  );
  assert.equal(invalid.field, "lead_days");
  await api("Manager", "PUT", tolerance(), { pm_tolerance_share: 0.2 }, 403);
  await api("Admin", "PUT", tolerance(), { pm_tolerance_share: 1 }, 400);
  await api("Admin", "PUT", tolerance(), { pm_tolerance_share: 0.2 });
  assert.equal(
    (await api("Viewer", "GET", tolerance())).pm_tolerance_share,
    0.2,
  );
  await api(
    "Planner",
    "POST",
    list(),
    inputs(asset, { tolerance_share: 0.3 }),
    403,
  );
  const { pm } = await make(asset, {}, "Manager");
  assert.equal(pm.mode, "fixed");
  assert.equal(pm.urgency, "normal");
  assert.equal(pm.work_type, "preventive");
  assert.equal(pm.effective_tolerance_share, 0.2);
  await api(
    "Planner",
    "PATCH",
    path(pm.id),
    { version: pm.version, tolerance_share: 0.5 },
    403,
  );
  const changed = await api("Admin", "PATCH", path(pm.id), {
    version: pm.version,
    tolerance_share: 0.15,
  });
  assert.equal(changed.pm.effective_tolerance_share, 0.15);
  await api(
    "Planner",
    "PATCH",
    path(pm.id),
    { version: pm.version, title: "Other title" },
    409,
  );
  await api(
    "Supervisor",
    "GET",
    `/api/sites/${other}/pms/${pm.id}`,
    undefined,
    404,
  );
  await api("Requester", "GET", path(pm.id), undefined, 404);
  await api(
    "Admin",
    "POST",
    `${path(pm.id)}/skip`,
    { kind: "skip", cycle_index: 1, reason: "Defer" },
    403,
  );
  await api("Admin", "PUT", tolerance(), { pm_tolerance_share: 0.1 });
});

it("sweeps at site lead time, catches a past start, and serializes two server processes", async () => {
  clock = date(5);
  const asset = await makeAsset("Sweep");
  const crew = await withActor(h.appPool, h.admin, async (tx) => {
    return createRecord(tx, "site_crew", { site_id: site, name: "Pump Crew" });
  });
  const first = await make(asset, {
    start_on: on(-20),
    urgency: "emergency",
    default_crew_id: crew.id,
    estimated_hours: 2.5,
  });
  const second = await make(asset);
  assert.equal(first.pm.next_due_on, on(10));
  assert.equal(first.open_work_order, null);
  await sweep(5);
  clock = date(6);
  // Separate app-login pools model two server processes.
  const secondProcess = new pg.Pool(h.appPool.options);
  try {
    await Promise.all([
      runPmSweep(h.appPool, clock),
      runPmSweep(secondProcess, clock),
    ]);
  } finally {
    await secondProcess.end();
  }
  await runPmSweep(h.appPool, clock);
  const result = await h.pool.query(
    "SELECT * FROM work_order WHERE pm_id = ANY($1::uuid[]) ORDER BY pm_id",
    [[first.pm.id, second.pm.id]],
  );
  assert.equal(result.rows.length, 2);
  const order = result.rows.find((r) => r.pm_id === first.pm.id);
  assert.equal(order.status, "approved");
  assert.equal(order.work_type, "preventive");
  assert.equal(order.crew_id, crew.id);
  assert.equal(Number(order.estimated_hours), 2.5);
  assert.equal(order.pm_cycle_index, 1);
  assert.equal(
    (await api("Viewer", "GET", `/api/work-orders/${order.id}`)).work_order.pm
      .due_on,
    on(10),
  );
  const detail1 = await api("Viewer", "GET", path(first.pm.id));
  const detail2 = await api("Viewer", "GET", path(second.pm.id));
  assert.equal(
    detail1.open_work_order.group_key,
    detail2.open_work_order.group_key,
  );
  assert.notEqual(detail1.open_work_order.id, detail2.open_work_order.id);
  const priority = await h.pool.query(
    "SELECT priority FROM work_order WHERE id=$1",
    [order.id],
  );
  assert.equal(priority.rows[0]?.priority, 1);
  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      tx.client.query(
        `INSERT INTO work_order(site_id, asset_id, location_id, title, work_type,
       urgency, priority, target_from, finish_by, pm_id, pm_cycle_index, pm_due_on, pm_version, pm_version_id, pm_tolerance_days)
     SELECT site_id, asset_id, location_id, title, work_type, urgency, priority,
       target_from, finish_by, pm_id, pm_cycle_index + 1, pm_due_on + 10, pm_version, pm_version_id, pm_tolerance_days
     FROM work_order WHERE id=$1`,
        [order.id],
      ),
    ),
    { code: "23505", constraint: "work_order_one_open_pm" },
  );
});

it("scores early, on time and late, records fixed overdue once, and issues the next order in lead", async () => {
  const scenarios = [
    { day: 7, due: 20, rows: ["early"] },
    { day: 10, due: 20, rows: ["on_time"] },
    { day: 19, due: 20, rows: ["late"] },
    { day: 26, due: 30, rows: ["overdue", "late"] },
  ] as const;
  for (const scenario of scenarios) {
    clock = date(6);
    const { pm } = await make(await makeAsset(`Score ${scenario.day}`));
    const id = await orderOf(pm.id);
    await start(id);
    await sweep(scenario.day);
    await move(id, "complete", "in_progress", "Technician");
    const after = await api("Viewer", "GET", path(pm.id));
    assert.deepEqual(
      after.outcomes.map((o: { outcome: string }) => o.outcome),
      scenario.rows,
    );
    const current = after.open_work_order?.pm_due_on ?? after.pm.next_due_on;
    assert.equal(current, on(scenario.due));
    if (scenario.day >= 19)
      assert.ok(after.open_work_order, "next order is already in lead");
    assert.equal(after.outcomes.at(-1).work_order_id, id);
  }
});

it("uses floating schedules and keeps the issued work order's tolerance", async () => {
  clock = date(6);
  const { pm } = await make(
    await makeAsset("Floating"),
    { mode: "floating", tolerance_share: 0.1 },
    "Admin",
  );
  const wo = await orderOf(pm.id);
  await start(wo);
  await api("Admin", "PATCH", path(pm.id), {
    version: pm.version,
    tolerance_share: 0.5,
  });
  clock = date(8);
  await move(wo, "complete", "in_progress", "Technician");
  const detail = await api("Viewer", "GET", path(pm.id));
  assert.equal(detail.outcomes[0].outcome, "early");
  assert.equal(detail.pm.next_due_on, on(18));
  const order = await api("Viewer", "GET", `/api/work-orders/${wo}`);
  assert.equal(order.work_order.pm.on_time_from, on(9));
  assert.equal(order.work_order.pm.on_time_through, on(11));
});

it("a 7-day PM's work order records one day each side, shows the day before to the day after, and is scored on it (PM rule 7, #1042)", async () => {
  for (const scenario of [
    { day: 8, outcome: "on_time" },
    { day: 9, outcome: "late" },
  ]) {
    clock = date(6);
    const { pm } = await make(await makeAsset(`Weekly ${scenario.day}`), {
      interval_days: 7,
      lead_days: 3,
    });
    const detail = await api("Viewer", "GET", path(pm.id));
    assert.equal(detail.open_work_order.pm_due_on, on(7));
    assert.equal(detail.open_work_order.pm_tolerance_days, 1);
    const id = detail.open_work_order.id;
    const order = (await api("Viewer", "GET", `/api/work-orders/${id}`))
      .work_order;
    assert.equal(order.pm.on_time_from, on(6));
    assert.equal(order.pm.on_time_through, on(8));
    await start(id);
    await sweep(scenario.day);
    await move(id, "complete", "in_progress", "Technician");
    const after = await api("Viewer", "GET", path(pm.id));
    assert.deepEqual(
      after.outcomes.map((o: { outcome: string }) => o.outcome),
      [scenario.outcome],
    );
  }
});

it("a work order that recorded 0.7 days before #1042 keeps its due day only and is scored late the day after", async () => {
  clock = date(2);
  const asset = await makeAsset("Weekly before");
  const { pm } = await make(asset, { interval_days: 7, lead_days: 3 });
  assert.equal((await api("Viewer", "GET", path(pm.id))).open_work_order, null);
  const id = await withActor(h.appPool, h.admin, async (tx) => {
    const found = await tx.client.query(
      `SELECT p.schedule, a.location_id, v.id AS version_id, v.number
        FROM pm p JOIN asset a ON a.id = p.asset_id
        JOIN pm_version v ON v.pm_id = p.id
        WHERE p.id=$1 ORDER BY v.number DESC LIMIT 1`,
      [pm.id],
    );
    const { schedule, location_id, version_id, number } = found.rows[0];
    const made = await insertWorkOrder(
      tx,
      people.get("Planner")?.id ?? "",
      site,
      {
        asset_id: asset,
        location_id,
        title: pm.title,
        work_type: "preventive",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      },
      null,
      {
        pm_id: pm.id,
        pm_cycle_index: 1,
        pm_due_on: on(7),
        pm_version: number,
        pm_version_id: version_id,
        pm_tolerance_days: 0.1 * 7,
        planned_parts: "[]",
        crew_id: null,
      },
    );
    await updateRecord(tx, "pm", pm.id, {
      schedule: JSON.stringify({
        ...schedule,
        open: {
          cycle: 1,
          created_day: schedule.day,
          due_day: schedule.time_due,
          due_reading: null,
          next_grid: schedule.time_due + 7,
          asset_paused: false,
          checkpoints: [],
        },
      }),
    });
    return made.id;
  });
  const order = (await api("Viewer", "GET", `/api/work-orders/${id}`))
    .work_order;
  assert.equal(order.pm.on_time_from, on(7));
  assert.equal(order.pm.on_time_through, on(7));
  await start(id);
  await sweep(8);
  await move(id, "complete", "in_progress", "Technician");
  const after = await api("Viewer", "GET", path(pm.id));
  assert.deepEqual(
    after.outcomes.map((o: { outcome: string }) => o.outcome),
    ["late"],
  );
});

it("records a person cancelling as skipped and a skip cancels the issued order", async () => {
  clock = date(6);
  const { pm } = await make(await makeAsset("Skip"));
  const order = await orderOf(pm.id);
  await move(order, "cancel", "approved", "Planner", "Production run");
  let detail = await api("Viewer", "GET", path(pm.id));
  assert.equal(detail.outcomes[0].outcome, "skipped");
  assert.equal(detail.outcomes[0].reason, "Production run");
  await sweep(16);
  const next = await orderOf(pm.id);
  const skip = { kind: "skip", cycle_index: 2, reason: "Waiting for access" };
  await api(
    "Team lead",
    "POST",
    `${path(pm.id)}/skip`,
    { ...skip, reason: " " },
    400,
  );
  await api("Team lead", "POST", `${path(pm.id)}/skip`, skip);
  detail = await api("Viewer", "GET", path(pm.id));
  assert.equal(detail.pm.next_due_on, on(30));
  assert.equal(detail.outcomes[0].reason, skip.reason);
  const cancelled = (await api("Viewer", "GET", `/api/work-orders/${next}`))
    .work_order;
  assert.equal(cancelled.status, "cancelled");

  const outcomeId = detail.outcomes[0].id;
  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "pm_cycle_outcome", outcomeId, { reason: "Changed" }),
    ),
  );
  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      tx.client.query(
        `INSERT INTO pm_cycle_outcome(site_id,pm_id,cycle_index,due_on,ended_on,outcome)
     VALUES ($1,$2,2,$3,$3,'overdue')`,
        [site, pm.id, on(22)],
      ),
    ),
    { code: "23505" },
  );

  for (const [table, id] of [
    ["pm", pm.id],
    ["asset", pm.asset_id],
  ]) {
    const trail = (await api(
      "Viewer",
      "GET",
      `/api/sites/${site}/audit?table=${table}&record=${id}`,
    )) as AuditPage;
    const recorded = trail.entries.find(
      (entry) =>
        entry.action === "PM cycle outcome recorded" &&
        JSON.stringify(entry).includes(skip.reason),
    );
    assert.ok(recorded, table);
    assert.ok(JSON.stringify(recorded).includes("Skipped"));
    assert.ok(JSON.stringify(recorded).includes(cancelled.code), table);
    if (table === "pm") {
      const actions = trail.entries.map((entry) => entry.action);
      assert.ok(actions.includes("Next due changed"));
      assert.ok(actions.includes("Schedule updated"));
      assert.ok(
        trail.entries.every(
          (entry) => entry.action !== "PM changed" || entry.fields.length > 0,
        ),
      );
      assert.ok(actions.includes("PM created"));
    }
  }
  await dispatchEvents(h.appPool);
  const event = await h.pool.query(
    `SELECT count(*)::int AS total FROM hum_event e JOIN notification_item i ON i.event_id=e.id
      WHERE e.kind='pm_cycle_outcome_recorded' AND e.record_id=$1`,
    [pm.id],
  );
  assert.equal(event.rows[0]?.total, 0);
});

it("records an explicit skip for an out-of-service asset as paused", async () => {
  clock = date(6);
  const asset = await makeAsset("Paused skip");
  const { pm } = await make(asset);
  const wo = await orderOf(pm.id);
  await api("Planner", "POST", `/api/assets/${asset}/state`, {
    from: "in_service",
    to: "out_of_service",
    reason: "Line stopped",
  });
  const detail = await api("Supervisor", "POST", `${path(pm.id)}/skip`, {
    cycle_index: 1,
    reason: "Asset unavailable",
    because: "asset_not_in_service",
  });
  assert.equal(detail.outcomes[0].outcome, "paused");
  assert.equal(detail.outcomes[0].work_order_id, wo);
  assert.equal(
    (await api("Viewer", "GET", `/api/work-orders/${wo}`)).work_order.status,
    "cancelled",
  );
});

it("keeps a finished PM cycle when its work order is reopened for rework", async () => {
  clock = date(6);
  const { pm } = await make(await makeAsset("Rework"));
  const wo = await orderOf(pm.id);
  await start(wo);
  clock = date(19);
  await move(wo, "complete", "in_progress", "Technician");
  const next = await orderOf(pm.id);
  await move(wo, "close", "complete", "Supervisor");
  await move(wo, "reopen", "closed", "Supervisor", "Check the repair");
  await move(wo, "complete", "in_progress", "Technician");
  const detail = await api("Viewer", "GET", path(pm.id));
  assert.equal(detail.open_work_order.id, next);
  assert.equal(detail.outcomes.length, 1);
});

it("imports a switched-off PM without issuing work or an event in the import transaction", async () => {
  clock = date(6);
  const asset = await makeAsset("Import");
  const pm = await withActor(h.appPool, h.admin, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'import', true)");
    return createRecord(tx, "pm", {
      ...inputs(asset),
      site_id: site,
      switched_off: false,
    });
  });
  const imported0 = (await api("Viewer", "GET", path(pm.id))).pm;
  assert.equal(imported0.state, "switched_off");
  assert.equal(imported0.switched_off_reason, "import");
  assert.equal(
    (await h.pool.query("SELECT 1 FROM hum_event WHERE record_id=$1", [pm.id]))
      .rowCount,
    0,
  );
  await sweep(6);
  await sweep(11);
  const imported = await api("Viewer", "GET", path(pm.id));
  assert.equal(imported.open_work_order, null);
  assert.equal(imported.outcomes[0].outcome, "switched_off");
  assert.equal(
    (await h.pool.query("SELECT 1 FROM work_order WHERE pm_id=$1", [pm.id]))
      .rowCount,
    0,
  );
});

it("applies offline completion and skip once, and pulls the PM and outcomes", async () => {
  clock = date(6);
  const { pm } = await make(await makeAsset("Offline"));
  const order = await orderOf(pm.id);
  await start(order);
  await sweep(20);
  const complete = change(
    "work_order",
    order,
    { kind: "complete", from: "in_progress" },
    10,
  );
  const receipt = await push("Technician", complete);
  assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  assert.deepEqual(await push("Technician", complete), {
    ...receipt,
    replayed: true,
  });
  const after = await api("Viewer", "GET", path(pm.id));
  assert.deepEqual(
    after.outcomes.map((o: { outcome: string }) => o.outcome),
    ["overdue", "on_time"],
  );
  const skip = change(
    "pm",
    pm.id,
    { kind: "skip", cycle_index: 3, reason: "Line closed" },
    20,
  );
  const skipped = await push("Team lead", skip);
  assert.equal(skipped.outcome, "applied", JSON.stringify(skipped));
  assert.deepEqual(await push("Team lead", skip), {
    ...skipped,
    replayed: true,
  });
  assert.equal(
    (await push("Team lead", { ...skip, change_id: randomUUID() })).outcome,
    "refused",
  );
  const device = await h.device(people.get("Team lead")?.id ?? "", "pm-sync");
  await device.engine.pull();
  assert.ok(device.store.record("pm", pm.id));
  assert.equal(
    device.store
      .records("pm_cycle_outcome")
      .filter((row) => row.data.pm_id === pm.id).length,
    3,
  );
  const history = await h.pool.query(
    "SELECT count(*)::int AS n FROM pm_cycle_outcome WHERE pm_id=$1",
    [pm.id],
  );
  assert.equal(history.rows[0]?.n, 3);
});

it("keeps a late offline completion for review on Cancelled work and Retired assets", async () => {
  for (const cause of ["cancelled", "retired"] as const) {
    clock = date(6);
    const asset = await makeAsset(`Late ${cause}`);
    const { pm } = await make(asset);
    const order = await orderOf(pm.id);
    await start(order);
    const entry = change(
      "work_order",
      order,
      { kind: "complete", from: "in_progress" },
      6,
    );
    clock = date(8);
    if (cause === "cancelled")
      await move(order, "cancel", "in_progress", "Planner", "Line closed");
    else
      await api("Admin", "POST", `/api/assets/${asset}/retire`, {
        reason: "Scrapped",
        children: "move_up",
        child_ids: [],
      });
    const receipt = await push("Technician", entry);
    assert.equal(receipt.outcome, "late", JSON.stringify(receipt));
    if (receipt.outcome !== "late") throw new Error("expected review");
    const review = await h.pool.query(
      "SELECT late_reason FROM sync_conflict WHERE id=$1",
      [receipt.review_id],
    );
    assert.equal(review.rows[0]?.late_reason, cause);
    const accept = change(
      "sync_conflict",
      receipt.review_id,
      { kind: "accept", seen: receipt.record_version },
      8,
    );
    const accepted = await push("Supervisor", accept);
    assert.equal(accepted.outcome, "applied", JSON.stringify(accepted));
    clock = new Date(clock.getTime() + REVIEW_UNDO_GRACE_MS + 1);
    await h.sync.finalizeDue();
    const after = await api("Viewer", "GET", path(pm.id));
    assert.deepEqual(
      after.outcomes.map((o: { outcome: string }) => o.outcome),
      cause === "cancelled" ? ["skipped"] : ["paused"],
    );
  }
});

it("numbers PMs per site, fixed once given, and shows the number on its work", async () => {
  clock = date(6);
  const asset = await makeAsset("Numbered");
  const first = (await make(asset, { title: "Check belts" })).pm;
  const second = (await make(asset, { title: "Check guards" })).pm;
  assert.match(first.code, /^PM-\d{4}$/);
  assert.equal(Number(second.code.slice(3)), Number(first.code.slice(3)) + 1);
  assert.equal(first.asset_name, "Sample Pump");
  assert.match(first.asset_code, /^AST-\d{4}$/);
  assert.equal(first.switched_off_reason, null);

  const elsewhere = await withActor(h.appPool, h.admin, async (tx) =>
    createRecord(tx, "pm", {
      ...inputs(await makeAsset("Numbered", other)),
      site_id: other,
    }),
  );
  const code = await h.pool.query("SELECT code FROM pm WHERE id=$1", [
    elsewhere.id,
  ]);
  assert.equal(code.rows[0]?.code, "PM-0001");
  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "pm", first.id, { code: "PM-9999" }),
    ),
    /pm_code_fixed/,
  );

  const listed = (await api("Viewer", "GET", list())).pms.find(
    (row: { id: string }) => row.id === first.id,
  );
  assert.equal(listed.code, first.code);

  const detail = await api("Viewer", "GET", path(first.id));
  const open = detail.open_work_order;
  assert.equal(open.status, "approved");
  assert.match(open.code, /^WO-\d+$/);
  assert.equal(open.pm_cycle_index, 1);
  assert.equal(open.pm_due_on, on(10));
  assert.equal(open.pm_tolerance_days, 1);
  const order = (await api("Viewer", "GET", `/api/work-orders/${open.id}`))
    .work_order;
  assert.equal(order.pm.code, first.code);
  assert.equal(order.pm.title, "Check belts");
  assert.equal(order.pm.on_time_from, on(9));
  assert.equal(order.pm.on_time_through, on(11));

  await move(open.id, "cancel", "approved", "Planner", "Line closed");
  const after = await api("Viewer", "GET", path(first.id));
  assert.equal(after.outcomes[0].work_order_code, open.code);
  const last = (await api("Viewer", "GET", list())).pms.find(
    (row: { id: string }) => row.id === first.id,
  ).last_outcome;
  assert.equal(last.work_order_code, open.code);

  const trail = (await api(
    "Viewer",
    "GET",
    `/api/sites/${site}/audit?table=pm&record=${first.id}`,
  )) as AuditPage;
  assert.ok(trail.entries.some((entry) => entry.code === first.code));

  const device = await h.device(people.get("Viewer")?.id ?? "", "pm-code");
  await device.engine.pull();
  assert.equal(device.store.record("pm", first.id)?.data.code, first.code);
});

const check = (title: string, reading = false) => ({
  section: "Checks",
  kind: reading ? "reading" : "pass_fail",
  title,
  required: false,
  reading_min: null,
  reading_max: reading ? 50 : null,
  reading_unit: reading ? "mbar" : null,
});
type Results = [title: string, result: "pass" | "fail" | number][];

/** A PM whose order is in progress with `results` posted in this order. */
async function worked(name: string, results: Results) {
  clock = date(6);
  const { pm } = await make(await makeAsset(name), {
    checklist: [
      check("Seal leak"),
      check("Coupling guard"),
      check("Base bolts"),
      check("Strainer pressure drop", true),
    ],
  });
  const order = await orderOf(pm.id);
  await start(order);
  const steps = new Map(
    (
      await h.pool.query<{ id: string; title: string }>(
        "SELECT id, title FROM checklist_step WHERE work_order_id=$1",
        [order],
      )
    ).rows.map((s) => [s.title, s.id]),
  );
  for (const [title, result] of results)
    await api(
      "Technician",
      "POST",
      `/api/work-orders/${order}/checklist/results`,
      {
        id: randomUUID(),
        step_id: steps.get(title),
        ...(typeof result === "number"
          ? { reading: result }
          : { outcome: result }),
        recorded_at: clock.toISOString(),
      },
      201,
    );
  return { pm: pm.id as string, order, steps };
}
const complete = (order: string) =>
  move(order, "complete", "in_progress", "Technician");
const outcomes = async (pm: string): Promise<Answer[]> =>
  (await api("Viewer", "GET", path(pm))).outcomes;

it("sends how many checklist steps failed on the newest outcome's work order (#1059)", async () => {
  const cases: [string, Results, number][] = [
    ["one", [["Seal leak", "fail"]], 1],
    [
      "three",
      [
        ["Seal leak", "fail"],
        ["Coupling guard", "fail"],
        ["Base bolts", "fail"],
      ],
      3,
    ],
    ["none", [["Seal leak", "pass"]], 0],
    ["reading outside its limits", [["Strainer pressure drop", 80]], 0],
    [
      "first result counts",
      [
        ["Seal leak", "pass"],
        ["Seal leak", "fail"],
        ["Coupling guard", "fail"],
        ["Coupling guard", "pass"],
      ],
      1,
    ],
  ];
  for (const [name, results, failed] of cases) {
    const { pm, order } = await worked(`Failed steps: ${name}`, results);
    await sweep(10);
    await complete(order);
    const [last] = await outcomes(pm);
    assert.equal(last?.outcome, "on_time", name);
    assert.equal(last?.failed_steps, failed, name);
  }
});

it("does not count a deleted step (#1059)", async () => {
  const { pm, order, steps } = await worked("Failed steps: deleted", [
    ["Seal leak", "fail"],
    ["Coupling guard", "fail"],
  ]);
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    // A started checklist is frozen, so the delete goes past its triggers.
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      "UPDATE checklist_step SET deleted_at=now() WHERE id=$1",
      [steps.get("Seal leak")],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  await complete(order);
  assert.equal((await outcomes(pm))[0]?.failed_steps, 1);
});

it("sends failed steps on the newest outcome only, and only with a work order (#1059)", async () => {
  const { pm, order } = await worked("Failed steps: newest", [
    ["Seal leak", "fail"],
  ]);
  await sweep(10);
  await complete(order);
  const skip = { kind: "skip", cycle_index: 2, reason: "Waiting for access" };
  await api("Team lead", "POST", `${path(pm)}/skip`, skip);
  const [skipped, completed] = await outcomes(pm);
  assert.equal(skipped?.outcome, "skipped");
  assert.equal(skipped?.work_order_id, null);
  assert.equal("failed_steps" in (skipped ?? {}), false);
  assert.equal(completed?.work_order_id, order);
  assert.equal("failed_steps" in (completed ?? {}), false);
});

it("counts a cancelled order's failed steps but keeps its outcome skipped (#1059)", async () => {
  const { pm, order } = await worked("Failed steps: cancelled", [
    ["Seal leak", "fail"],
  ]);
  await move(order, "cancel", "in_progress", "Planner", "Production run");
  const [last] = await outcomes(pm);
  assert.equal(last?.outcome, "skipped");
  assert.equal(last?.failed_steps, 1);
});
