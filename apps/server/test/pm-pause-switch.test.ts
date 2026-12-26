import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { AuditPage, Role } from "@hum/session";
import type { Receipt } from "@hum/sync";
import { runPmSweep } from "../src/pms.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

let h: SyncHarness;
let site: string;
let clock: Date;
const people = new Map<Role, { id: string; token: string }>();
const date = (n: number) => new Date(Date.UTC(2026, 9, 1 + n, 12));
const on = (n: number) => date(n).toISOString().slice(0, 10);

// biome-ignore lint/suspicious/noExplicitAny: the helper exercises several HTTP response shapes
type Answer = Record<string, any>;

async function api(
  role: Role,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<Answer> {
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

const pms = () => `/api/sites/${site}/pms`;
const pmPath = (id: string) => `${pms()}/${id}`;
const read = (id: string) => api("Viewer", "GET", pmPath(id));
const outcomesOf = async (id: string) =>
  (await read(id)).outcomes
    .map((o: Answer) => [o.due_on, o.outcome])
    .sort((a: string[], b: string[]) =>
      (a[0] as string).localeCompare(b[0] as string),
    );

async function makeAsset(name: string, parent: Answer | null = null) {
  return withActor(h.appPool, h.admin, async (tx): Promise<Answer> => {
    const location_id =
      parent?.location_id ??
      (await createRecord(tx, "location", { site_id: site, name })).id;
    return createRecord(tx, "asset", {
      site_id: site,
      location_id,
      parent_id: parent?.id ?? null,
      name,
    });
  });
}

async function makePm(asset: Answer, overrides: Answer = {}): Promise<string> {
  const made = await api(
    "Planner",
    "POST",
    pms(),
    {
      asset_id: asset.id,
      title: "Inspect seals",
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
      ...overrides,
    },
    201,
  );
  return made.pm.id;
}

async function sweep(day: number) {
  clock = date(day);
  return runPmSweep(h.appPool, clock);
}

async function setState(
  asset: Answer,
  from: string,
  to: string,
  day: number,
): Promise<void> {
  clock = date(day);
  await api("Planner", "POST", `/api/assets/${asset.id}/state`, { from, to });
}

async function orderOf(pm: string): Promise<string> {
  const { open_work_order } = await read(pm);
  assert.ok(open_work_order?.id);
  return open_work_order.id;
}

async function complete(order: string, day: number) {
  clock = date(day);
  const planner = people.get("Planner")?.id ?? "";
  const step = (role: Role, kind: string, from: string) =>
    api(role, "POST", `/api/work-orders/${order}/${kind}`, { from });
  await step("Planner", "plan", "approved");
  await readyToSchedule(h.appPool, planner, order);
  await step("Planner", "schedule", "planned");
  await step("Technician", "start", "scheduled");
  await step("Technician", "complete", "in_progress");
}

const ordersOf = async (pm: string) =>
  (
    await h.pool.query(
      "SELECT status, pm_due_on::text AS due FROM work_order WHERE pm_id=$1 ORDER BY pm_due_on",
      [pm],
    )
  ).rows;

before(async () => {
  clock = date(5);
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

it("pauses every PM on an asset out of service or in storage, and a fixed PM resumes at its next future grid point", async () => {
  for (const away of ["out_of_service", "in_storage"]) {
    clock = date(5);
    const asset = await makeAsset(`Paused ${away}`);
    const ids = [
      await makePm(asset),
      await makePm(asset, { title: "Check guards" }),
    ];
    await setState(asset, "in_service", away, 5);
    for (const id of ids) assert.equal((await read(id)).pm.state, "paused");
    await sweep(11);
    for (const id of ids) {
      assert.deepEqual(await outcomesOf(id), [[on(10), "paused"]]);
      assert.deepEqual(await ordersOf(id), []);
    }
    await setState(asset, away, "in_service", 25);
    for (const id of ids) {
      assert.deepEqual(await outcomesOf(id), [
        [on(10), "paused"],
        [on(20), "paused"],
      ]);
      const { pm } = await read(id);
      assert.equal(pm.state, "on");
      assert.equal(pm.next_due_on, on(30));
      assert.deepEqual(await ordersOf(id), []);
    }
    await sweep(26);
    for (const id of ids)
      assert.deepEqual(await ordersOf(id), [
        { status: "approved", due: on(30) },
      ]);
  }
});

it("keeps an open work order open and flags it, records later due points paused and not overdue, and records its skip as paused", async () => {
  clock = date(6);
  const asset = await makeAsset("Flagged");
  const id = await makePm(asset);
  const order = await orderOf(id);
  const flag = async () =>
    (await api("Viewer", "GET", `/api/work-orders/${order}`)).work_order.pm
      .asset_paused;
  assert.equal(await flag(), undefined);
  await setState(asset, "in_service", "out_of_service", 8);
  assert.equal(await flag(), true);
  const paused = await read(id);
  assert.equal(paused.open_work_order.status, "approved");
  assert.equal(paused.open_work_order.asset_paused, true);
  const listed = (await api("Viewer", "GET", pms())).pms.find(
    (pm: Answer) => pm.id === id,
  );
  assert.equal(listed.open_asset_paused, true);
  await sweep(21);
  assert.deepEqual(await outcomesOf(id), [[on(20), "paused"]]);
  await api("Team lead", "POST", `${pmPath(id)}/skip`, {
    kind: "skip",
    cycle_index: 1,
    reason: "Pump is off the line",
    because: "asset_not_in_service",
  });
  assert.deepEqual(await outcomesOf(id), [
    [on(10), "paused"],
    [on(20), "paused"],
  ]);
  assert.deepEqual(await ordersOf(id), [{ status: "cancelled", due: on(10) }]);

  const back = await makeAsset("Back in time");
  clock = date(6);
  const kept = await makePm(back);
  await setState(back, "in_service", "in_storage", 8);
  await setState(back, "in_storage", "in_service", 9);
  assert.equal((await read(kept)).open_work_order.asset_paused, false);
  await complete(await orderOf(kept), 10);
  assert.deepEqual(await outcomesOf(kept), [[on(10), "on_time"]]);
});

it("keeps a floating PM's due date unless a cycle fell due, then counts one interval from the return", async () => {
  clock = date(5);
  const asset = await makeAsset("Floating");
  const id = await makePm(asset, { mode: "floating" });
  const due = async () => (await read(id)).pm.next_due_on;
  assert.equal(await due(), on(10));
  await setState(asset, "in_service", "out_of_service", 5);
  await setState(asset, "out_of_service", "in_service", 5);
  assert.equal(await due(), on(10));
  await setState(asset, "in_service", "out_of_service", 5);
  await setState(asset, "out_of_service", "in_service", 13);
  assert.equal(await due(), on(23));
  assert.deepEqual(await outcomesOf(id), [[on(10), "paused"]]);
});

it("ends the PMs of a retired asset and its children and cancels their open work orders, in the asset's transaction", async () => {
  clock = date(6);
  const asset = await makeAsset("Retired");
  const child = await makeAsset("Retired motor", asset);
  const ids = [await makePm(asset), await makePm(child)];
  const order = await orderOf(ids[0] as string);
  clock = date(8);
  await api("Admin", "POST", `/api/assets/${asset.id}/retire`, {
    reason: "Scrapped",
    children: "retire",
    child_ids: [child.id],
  });
  for (const id of ids) {
    const { pm, open_work_order } = await read(id);
    assert.equal(pm.state, "ended");
    assert.equal(open_work_order, null);
    assert.deepEqual(await outcomesOf(id), [[on(10), "paused"]]);
    assert.deepEqual(await ordersOf(id), [
      { status: "cancelled", due: on(10) },
    ]);
  }
  const writers = await h.pool.query(
    `SELECT sync_txid::text FROM asset WHERE id = ANY($1)
     UNION SELECT sync_txid::text FROM pm WHERE id = ANY($2)
     UNION SELECT sync_txid::text FROM work_order WHERE pm_id = ANY($2)
     UNION SELECT sync_txid::text FROM pm_cycle_outcome WHERE pm_id = ANY($2)`,
    [[asset.id, child.id], ids],
  );
  assert.equal(writers.rowCount, 1, "one transaction wrote every row");
  const { events } = await api("Viewer", "GET", `/api/work-orders/${order}`);
  const cancelled = events.find((e: Answer) => e.to_status === "cancelled");
  assert.equal(cancelled.reason, "Asset retired");

  for (const action of ["raise", "switch-on"])
    assert.equal(
      (
        await api(
          "Planner",
          "POST",
          `${pmPath(ids[0] as string)}/${action}`,
          undefined,
          409,
        )
      ).error,
      "pm_asset_retired",
    );

  await api("Admin", "POST", `/api/assets/${asset.id}/restore`, {
    reason: "Put back for spares",
  });
  await setState(asset, "in_storage", "in_service", 9);
  await sweep(40);
  assert.equal((await read(ids[0] as string)).pm.state, "ended");
  assert.equal((await outcomesOf(ids[0] as string)).length, 1);
});

it("pauses from the day a phone made the asset move, when it arrives later", async () => {
  clock = date(5);
  const asset = await makeAsset("Moved offline");
  const id = await makePm(asset);
  clock = date(12);
  const { receipts } = await api("Planner", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        table: "asset",
        record_id: asset.id,
        site_id: site,
        op: "command",
        fields: { kind: "state", from: "in_service", to: "out_of_service" },
        base: {},
        made_at: date(5).toISOString(),
        made_offline: true,
      },
    ],
  });
  assert.equal((receipts as Receipt[])[0]?.outcome, "applied");
  assert.equal((await read(id)).pm.state, "paused");
  assert.deepEqual(await outcomesOf(id), [[on(10), "paused"]]);
  assert.deepEqual(await ordersOf(id), []);
});

it("lists a PM whose last completion is more than one interval old and lets a Planner raise its work order early, once", async () => {
  clock = date(6);
  const asset = await makeAsset("Raise");
  const id = await makePm(asset);
  const row = async () =>
    (await api("Planner", "GET", pms())).pms.find((pm: Answer) => pm.id === id);
  const raise = (role: Role, status: number) =>
    api(role, "POST", `${pmPath(id)}/raise`, undefined, status);
  assert.equal((await raise("Planner", 409)).error, "pm_work_order_open");
  const { open_work_order: listed } = await row();
  assert.equal(listed.id, await orderOf(id));
  assert.match(listed.code, /^WO-/);
  assert.equal(listed.pm_due_on, on(10));
  await complete(await orderOf(id), 10);
  assert.equal((await row()).open_work_order, null);
  assert.equal((await row()).last_completed_on, on(10));
  assert.equal((await row()).needs_attention, false);
  assert.equal(
    (await raise("Planner", 409)).error,
    "pm_not_overdue_for_completion",
  );
  await setState(asset, "in_service", "out_of_service", 11);
  clock = date(20);
  assert.equal((await row()).needs_attention, false);
  clock = date(21);
  assert.equal((await row()).needs_attention, true, "listed while paused too");
  assert.equal((await raise("Planner", 409)).error, "pm_paused");
  await setState(asset, "out_of_service", "in_service", 23);
  const waiting = await row();
  assert.equal(waiting.needs_attention, true);
  assert.equal(waiting.next_due_on, on(30));
  assert.equal((await read(id)).open_work_order, null, "its lead is day 26");
  assert.equal((await raise("Supervisor", 403)).error, "role_refused");
  const raised = await raise("Planner", 200);
  assert.equal(raised.open_work_order.status, "approved");
  assert.equal((await raise("Planner", 409)).error, "pm_work_order_open");
  await sweep(26);
  assert.deepEqual(
    (await ordersOf(id)).map((o) => [o.status, o.due]),
    [
      ["complete", on(10)],
      ["approved", on(30)],
    ],
  );
  await complete(await orderOf(id), 27);
  assert.equal((await row()).needs_attention, false);
});

it("switches a PM off with a reason and on again, with who, when and why on its cycles, its audit trail and the phone", async () => {
  clock = date(5);
  const asset = await makeAsset("Switch");
  const id = await makePm(asset);
  const off = (role: Role, reason: unknown, status: number) =>
    api(role, "POST", `${pmPath(id)}/switch-off`, { reason }, status);
  const why = "Line rebuilt, new plan coming";
  assert.equal((await off("Technician", why, 403)).error, "role_refused");
  assert.equal((await off("Planner", "   ", 400)).field, "reason");
  const { pm } = await off("Planner", `  ${why} `, 200);
  assert.equal(pm.state, "switched_off");
  assert.equal(pm.switched_off_reason, why);
  assert.equal(pm.switched_off_by, people.get("Planner")?.id);
  assert.equal(pm.switched_off_by_name, "Sample Planner");
  assert.ok(pm.switched_off_at);
  assert.equal(
    (await off("Manager", why, 409)).error,
    "pm_already_switched_off",
  );
  await sweep(21);

  const device = await h.device(people.get("Technician")?.id ?? "", "pm-off");
  await device.engine.pull();
  const synced = device.store.record("pm", id)?.data;
  assert.equal(synced?.switched_off_reason, why);
  assert.equal(synced?.switched_off_by_name, "Sample Planner");

  const now = (await read(id)).pm;
  await api("Planner", "PATCH", pmPath(id), {
    version: now.version,
    lead_days: 3,
  });
  await sweep(31);
  const during = await read(id);
  assert.equal(during.pm.state, "switched_off");
  assert.equal(during.open_work_order, null);
  assert.deepEqual(await outcomesOf(id), [
    [on(10), "switched_off"],
    [on(20), "switched_off"],
    [on(30), "switched_off"],
  ]);
  for (const outcome of during.outcomes) {
    assert.equal(outcome.reason, why);
    assert.equal(outcome.switched_off_by, people.get("Planner")?.id);
    assert.equal(outcome.switched_off_by_name, "Sample Planner");
    assert.equal(outcome.switched_off_at, pm.switched_off_at);
  }

  clock = date(33);
  const { pm: back } = await api("Manager", "POST", `${pmPath(id)}/switch-on`);
  assert.equal(back.state, "on");
  assert.equal(back.next_due_on, on(40));
  assert.equal(back.switched_off_reason, null);
  assert.equal(back.switched_off_by, null);
  assert.equal(
    (await api("Manager", "POST", `${pmPath(id)}/switch-on`, undefined, 409))
      .error,
    "pm_not_switched_off",
  );
  await sweep(37);
  assert.deepEqual(await ordersOf(id), [{ status: "approved", due: on(40) }]);
  await device.engine.pull();
  assert.equal(device.store.record("pm", id)?.data.switched_off_reason, null);

  const trail = (await api(
    "Viewer",
    "GET",
    `/api/sites/${site}/audit?table=pm&record=${id}`,
  )) as AuditPage;
  const entry = trail.entries.find(
    (e) =>
      JSON.stringify(e).includes(why) &&
      JSON.stringify(e).includes("Switch-off reason"),
  );
  assert.ok(entry);
  assert.ok(JSON.stringify(entry).includes("Sample Planner"));
});

it("leaves an open work order open when its PM is switched off, and creates none after it", async () => {
  clock = date(6);
  const id = await makePm(await makeAsset("Off while open"));
  const order = await orderOf(id);
  await api("Planner", "POST", `${pmPath(id)}/switch-off`, {
    reason: "Under review",
  });
  const { open_work_order } = await read(id);
  assert.equal(open_work_order.id, order);
  assert.equal(open_work_order.status, "approved");
  await complete(order, 10);
  await sweep(21);
  assert.deepEqual(await outcomesOf(id), [
    [on(10), "on_time"],
    [on(20), "switched_off"],
  ]);
  assert.equal((await ordersOf(id)).length, 1);
});

it("starts an imported PM switched off for review, and a person switches it on", async () => {
  clock = date(5);
  const asset = await makeAsset("Import");
  const { id } = await withActor(h.appPool, h.admin, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'import', true)");
    return createRecord(tx, "pm", {
      site_id: site,
      asset_id: asset.id,
      title: "Inspect seals",
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
    });
  });
  const imported = (await read(id)).pm;
  assert.equal(imported.switched_off_reason, "import");
  assert.equal(imported.switched_off_by_import, true);
  await sweep(5);
  await sweep(11);
  assert.deepEqual(await outcomesOf(id), [[on(10), "switched_off"]]);
  assert.deepEqual(await ordersOf(id), []);
  const { pm } = await api("Planner", "POST", `${pmPath(id)}/switch-on`);
  assert.equal(pm.state, "on");
  assert.equal(pm.next_due_on, on(20));
  await sweep(16);
  assert.deepEqual(await ordersOf(id), [{ status: "approved", due: on(20) }]);

  const byPerson = await api("Planner", "POST", `${pmPath(id)}/switch-off`, {
    reason: "import",
  });
  assert.equal(byPerson.pm.switched_off_by_import, false);
  const device = await h.device(people.get("Technician")?.id ?? "", "pm-imp");
  await device.engine.pull();
  assert.equal(
    device.store.record("pm", id)?.data.switched_off_by_import,
    false,
  );

  const neverSwept = await withActor(h.appPool, h.admin, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'import', true)");
    return createRecord(tx, "pm", {
      site_id: site,
      asset_id: asset.id,
      title: "Check guards",
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
    });
  });
  const first = await api(
    "Planner",
    "POST",
    `${pmPath(neverSwept.id)}/switch-on`,
  );
  assert.equal(first.pm.state, "on");
  assert.equal(first.open_work_order?.status, "approved");
});

const IMPORTED = "Imported switched off for review";

async function auditedSwitchOffReasons(id: string) {
  const { entries } = (await api(
    "Viewer",
    "GET",
    `/api/sites/${site}/audit?table=pm&record=${id}`,
  )) as AuditPage;
  assert.ok(!JSON.stringify(entries).includes("switched_off_by_import"));
  const shown = (name: string) =>
    entries
      .flatMap((e) => e.fields)
      .filter((f) => f.name === name)
      .map((f) => [f.before, f.after])
      .reverse();
  return {
    pm: shown("Switch-off reason"),
    cycles: shown("Reason"),
  };
}

async function importPm(title: string): Promise<string> {
  const asset = await makeAsset(title);
  const { id } = await withActor(h.appPool, h.admin, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'import', true)");
    return createRecord(tx, "pm", {
      site_id: site,
      asset_id: asset.id,
      title,
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
    });
  });
  return id;
}

async function rewriteAudit(sql: string, params: unknown[]) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(sql, params);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

async function exportedSwitchOffReasons(title: string) {
  const res = await h.app.request(`/api/sites/${site}/audit/exports`, {
    method: "POST",
    headers: {
      ...h.bearer(people.get("Manager")?.token ?? ""),
      "content-type": "application/json",
    },
    body: JSON.stringify({ q: title }),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /^text\/csv/);
  const [header = [], ...rows] = (await res.text())
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split("\r\n")
    .map((line) => line.slice(1, -1).split('","'));
  const field = header.indexOf("Field");
  assert.ok(field > 0, header.join());
  return rows
    .filter((r) => /^(Switch-off reason|Reason)$/.test(r[field] ?? ""))
    .map((r) => r.slice(field, field + 3))
    .reverse();
}

it("shows a typed switch-off reason of import as typed, and an import as an import, in the audit trail", async () => {
  clock = date(5);
  const id = await importPm("Imported then typed");
  await sweep(5);
  await sweep(11);
  await api("Planner", "POST", `${pmPath(id)}/switch-on`);
  await api("Planner", "POST", `${pmPath(id)}/switch-off`, {
    reason: "import",
  });
  await sweep(21);
  await api("Planner", "POST", `${pmPath(id)}/switch-on`);

  assert.deepEqual(await auditedSwitchOffReasons(id), {
    pm: [
      [null, IMPORTED],
      [IMPORTED, null],
      [null, "import"],
      ["import", null],
    ],
    cycles: [
      [null, IMPORTED],
      [null, "import"],
    ],
  });
  assert.deepEqual(await exportedSwitchOffReasons("Imported then typed"), [
    ["Switch-off reason", "", IMPORTED],
    ["Reason", "", IMPORTED],
    ["Switch-off reason", IMPORTED, ""],
    ["Switch-off reason", "", "import"],
    ["Reason", "", "import"],
    ["Switch-off reason", "import", ""],
  ]);
});

it("doesn't call a cycle's switch-off an import when its PM has no earlier audit entry", async () => {
  clock = date(5);
  const id = await importPm("Imported with no history");
  await sweep(5);
  await sweep(11);
  await rewriteAudit(
    "DELETE FROM audit_entry WHERE table_name = 'pm' AND record_id = $1",
    [id],
  );

  assert.deepEqual(await auditedSwitchOffReasons(id), {
    pm: [],
    cycles: [[null, "import"]],
  });
});

it("shows an import from before Hum kept who switched a PM off as an import in the audit trail", async () => {
  clock = date(5);
  const id = await importPm("Imported long ago");
  await sweep(5);
  await sweep(11);
  await rewriteAudit(
    `UPDATE audit_entry
     SET before_value = before_value - $2::text[], after_value = after_value - $2::text[]
     WHERE record_id = $1 OR after_value ->> 'pm_id' = $1::text`,
    [
      id,
      [
        "switched_off_reason",
        "switched_off_by",
        "switched_off_by_name",
        "switched_off_at",
        "switched_off_by_import",
      ],
    ],
  );
  await api("Planner", "POST", `${pmPath(id)}/switch-on`);

  assert.deepEqual(await auditedSwitchOffReasons(id), {
    pm: [[IMPORTED, null]],
    cycles: [[null, IMPORTED]],
  });
});
