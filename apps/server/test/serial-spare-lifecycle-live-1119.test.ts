import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { Change } from "@hum/sync";
import {
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

test("unseeded serial lifecycle boundaries through authenticated app routes", async (t) => {
  let clock = Date.now();
  const h = await startSyncHarness({ now: () => clock });
  t.after(() => h.close());
  const tech = await h.person("Example Movement Technician");
  const keeper = await h.person("Example Movement Keeper");
  const planner = await h.person("Example Movement Planner");
  const supervisor = await h.person("Example Movement Supervisor");
  const viewer = await h.person("Example Movement Viewer");
  const remote = await h.person("Example Remote Keeper");
  const site = await h.createSite(
    "Example Movement Site",
    [tech],
    ["Technician"],
  );
  await h.createSite("Example Remote Site", [remote], ["Storekeeper"]);
  await noCloseOutRequired(h.pool, site.id);

  const fixture = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [keeper, "Storekeeper"],
      [planner, "Planner"],
      [supervisor, "Supervisor"],
      [viewer, "Viewer"],
    ])
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const location = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Example Bay",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: location.id,
      name: "Example Seal Assembly",
    });
    const room = await createRecord(tx, "storeroom", {
      site_id: site.id,
      name: "Example Store",
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      name: "Example Bin",
    });
    const part = await createRecord(tx, "part", {
      site_id: site.id,
      organisation_id: site.organisation_id,
      name: "Example Seal",
      code: "SEAL-1119",
      tracks_serial_spares: true,
      stock_unit: "each",
    });
    return { bin, part, location, asset };
  });

  const tokens = new Map<string, string>();
  for (const person of [
    tech,
    keeper,
    planner,
    supervisor,
    viewer,
    remote,
    h.admin,
  ])
    tokens.set(person, (await h.signIn(person)).token);
  async function api<T>(
    person: string,
    method: string,
    path: string,
    body?: unknown,
    status = 200,
  ) {
    const response = await h.app.request(path, {
      method,
      headers: {
        ...h.bearer(tokens.get(person) ?? ""),
        "content-type": "application/json",
        origin: "https://hum.example.test",
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    assert.equal(
      response.status,
      status,
      `${method} ${path} ${JSON.stringify(result)}`,
    );
    return result as T;
  }

  const sitePath = `/api/sites/${site.id}`;
  const { work_order: order } = await api<{ work_order: { id: string } }>(
    planner,
    "POST",
    `${sitePath}/work-orders`,
    {
      asset_id: fixture.asset.id,
      location_id: fixture.location.id,
      title: "Fit example seal",
      work_type: "corrective",
      urgency: "normal",
    },
    201,
  );
  const path = `${sitePath}/part-issues`;
  const serial = "EX-UNSEEDED";
  async function receipt(
    quantity: number,
    cost: number,
    ref: string,
    partId = fixture.part.id,
    serialNumber = serial,
  ) {
    const booked = await api<{ rows: { status: string }[] }>(
      keeper,
      "POST",
      `${sitePath}/parts/opening-balances`,
      {
        source: "person",
        rows: [
          {
            part_id: partId,
            bin_id: fixture.bin.id,
            quantity,
            unit_cost: cost,
            source_ref: ref,
            serial_number: serialNumber,
          },
        ],
      },
    );
    assert.equal(booked.rows[0]?.status, "posted");
  }
  await receipt(1, 4, "example-1108-1");
  const binId = (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM part_bin WHERE site_id = $1 AND part_id = $2",
      [site.id, fixture.part.id],
    )
  ).rows[0]?.id;
  assert.ok(binId);
  const issueId = randomUUID();
  const issue = {
    id: issueId,
    part_bin_id: binId,
    quantity: 1,
    work_order_id: order.id,
    seen_on_hand: 1,
  };

  const available = `${sitePath}/part-bins/${binId}/available-serials`;
  assert.deepEqual(await api(tech, "GET", available), { serials: [serial] });
  await api(tech, "POST", path, { ...issue, serial_number: "UNKNOWN" }, 409);
  await api(tech, "POST", path, issue, 400);
  const issued = { ...issue, serial_number: serial };
  const posted = await api<{
    issue: { id: string; serial_number: string; amount: string };
    on_hand: number;
  }>(tech, "POST", path, issued);
  assert.deepEqual(
    [
      posted.issue.id,
      posted.issue.serial_number,
      posted.issue.amount,
      posted.on_hand,
    ],
    [issue.id, serial, "4.0000", 0],
  );
  assert.deepEqual(await api(tech, "POST", path, issued), posted);
  await api(tech, "POST", path, { ...issued, serial_number: "DIFFERENT" }, 409);
  await api(
    tech,
    "POST",
    `${path}/${issue.id}/returns`,
    { id: randomUUID(), quantity: 1 },
    409,
  );

  const repair = await api<{ work_order: { id: string } }>(
    planner,
    "POST",
    `${sitePath}/work-orders`,
    {
      asset_id: fixture.asset.id,
      location_id: fixture.location.id,
      title: "Repair example seal",
      work_type: "corrective",
      urgency: "normal",
    },
    201,
  );
  const repairPath = `${sitePath}/work-orders/${repair.work_order.id}/serial-repair`;
  const installed = await api<{ installed: { id: string; serial: string }[] }>(
    tech,
    "GET",
    repairPath,
  );
  assert.deepEqual(
    installed.installed.map(({ id, serial }) => [id, serial]),
    [[issue.id, serial]],
  );
  const cycleId = randomUUID();
  const cyclePath = `${sitePath}/serial-spare-cycles/${cycleId}`;
  const removal = {
    original_issue_id: issue.id,
    repair_work_order_id: repair.work_order.id,
  };
  await api(viewer, "POST", `${cyclePath}/removal`, removal, 403);
  assert.deepEqual(await api(tech, "POST", `${cyclePath}/removal`, removal), {
    id: cycleId,
  });
  assert.deepEqual(await api(tech, "POST", `${cyclePath}/removal`, removal), {
    id: cycleId,
  });
  const repairState = await api<{
    installed: unknown[];
    removed: { id: string; expense: string | null }[];
  }>(tech, "GET", repairPath);
  assert.deepEqual(repairState.installed, []);
  assert.deepEqual(
    repairState.removed.map(({ id, expense }) => [id, expense]),
    [[cycleId, null]],
  );
  const removed = await api<{
    cycle: { serial_number: string; repair_cost_id: string | null };
  }>(tech, "GET", cyclePath);
  assert.deepEqual(
    [removed.cycle.serial_number, removed.cycle.repair_cost_id],
    [serial, null],
  );

  const costPath = `/api/work-orders/${repair.work_order.id}/other-costs`;
  const cost = {
    id: randomUUID(),
    description: "Example seal repair",
    amount: "40.00",
    category_key: "other",
  };
  await api(planner, "POST", costPath, cost, 201);
  await api(
    planner,
    "POST",
    `/api/work-orders/${order.id}/other-costs`,
    { ...cost, id: randomUUID() },
    201,
  );
  const costs = await api<{ expenses: { id: string; description: string }[] }>(
    planner,
    "GET",
    repairPath,
  );
  assert.deepEqual(costs.expenses, [
    { id: cost.id, description: cost.description },
  ]);
  await api(
    planner,
    "POST",
    `${cyclePath}/repair-cost`,
    { repair_cost_id: randomUUID() },
    409,
  );
  await api(planner, "POST", `${cyclePath}/repair-cost`, {
    repair_cost_id: cost.id,
  });
  await api(planner, "POST", `${cyclePath}/repair-cost`, {
    repair_cost_id: cost.id,
  });
  const linked = await api<{
    removed: { expense: string | null }[];
    expenses: unknown[];
  }>(planner, "GET", repairPath);
  assert.equal(linked.removed[0]?.expense, cost.description);
  assert.deepEqual(linked.expenses, []);
  const charges = await h.pool.query(
    "SELECT amount::text FROM work_order_other_cost WHERE work_order_id = $1",
    [repair.work_order.id],
  );
  assert.deepEqual(charges.rows, [{ amount: "40.00" }]);

  const audit = await api<{ entries: { action: string }[] }>(
    tech,
    "GET",
    `${sitePath}/audit?table=work_order&record=${repair.work_order.id}`,
  );
  assert.ok(
    audit.entries.some(({ action }) => action.includes("Recorded removal")),
  );
  assert.ok(
    audit.entries.some(({ action }) =>
      action.includes("Linked repair expense"),
    ),
  );

  const actionPath = `${cyclePath}/actions`;
  const pass = { id: randomUUID(), kind: "inspect", outcome: "pass" };
  await api(tech, "POST", actionPath, pass);
  const release = { id: randomUUID(), kind: "release", inspection_id: pass.id };
  await api(keeper, "POST", actionPath, release);
  await api(keeper, "POST", actionPath, { ...release, id: randomUUID() }, 409);
  assert.deepEqual(await api(tech, "GET", available), { serials: [serial] });
  const next = await api<typeof posted>(tech, "POST", path, {
    ...issued,
    id: randomUUID(),
  });
  assert.deepEqual(
    [next.issue.serial_number, next.issue.amount, next.on_hand],
    [serial, "4.0000", 0],
  );

  const offlineRemoval: Change = {
    change_id: randomUUID(),
    record_id: randomUUID(),
    table: "serial_spare_repair_cycle",
    op: "create",
    fields: {
      original_issue_id: next.issue.id,
      repair_work_order_id: repair.work_order.id,
    },
    site_id: site.id,
    made_at: new Date(clock).toISOString(),
    made_offline: true,
    base: {},
  };
  const token = tokens.get(tech);
  assert.ok(token);
  const transport = h.httpTransport(token);
  const push = () =>
    transport
      .push({ changes: [offlineRemoval] })
      .then(({ receipts }) => receipts[0]);
  assert.equal((await push())?.outcome, "applied");
  assert.equal((await push())?.replayed, true);
  const afterReplay = await api<{ removed: { id: string }[] }>(
    tech,
    "GET",
    repairPath,
  );
  assert.equal(
    afterReplay.removed.filter(({ id }) => id === offlineRemoval.record_id)
      .length,
    1,
  );

  const lateSerial = "EX-LATE";
  await receipt(1, 4, "example-1119-late", fixture.part.id, lateSerial);
  const orderPath = `/api/work-orders/${order.id}`;
  await api(planner, "POST", `${orderPath}/plan`, { from: "approved" });
  await readyToSchedule(h.pool, planner, order.id);
  await api(planner, "POST", `${orderPath}/schedule`, { from: "planned" });
  await api(tech, "POST", `${orderPath}/start`, { from: "scheduled" });
  await api(supervisor, "POST", `${orderPath}/complete`, {
    from: "in_progress",
  });
  await api(supervisor, "POST", `${orderPath}/close`, { from: "complete" });

  const lateIssue: Change = {
    ...offlineRemoval,
    change_id: randomUUID(),
    record_id: randomUUID(),
    table: "part_movement",
    fields: {
      part_bin_id: binId,
      work_order_id: order.id,
      quantity: 1,
      seen_on_hand: 1,
      serial_number: lateSerial,
    },
  };
  const latePush = () =>
    transport
      .push({ changes: [lateIssue] })
      .then(({ receipts }) => receipts[0]);
  const waiting = await latePush();
  assert.equal(waiting?.outcome, "late");
  if (waiting?.outcome !== "late") throw Error("Missing pending serial issue");
  assert.equal((await latePush())?.replayed, true);
  assert.deepEqual(await api(tech, "GET", available), { serials: [] });

  const stockAndCharge = async () =>
    (
      await h.pool.query(
        `SELECT b.on_hand::text, i.serial_number, i.pending, i.amount::text
       FROM part_movement i JOIN part_bin b ON b.id = i.part_bin_id WHERE i.id = $1`,
        [lateIssue.record_id],
      )
    ).rows;
  const charged = {
    on_hand: "0.000",
    serial_number: lateSerial,
    amount: "4.0000",
  };
  assert.deepEqual(await stockAndCharge(), [{ ...charged, pending: true }]);

  const reviewToken = tokens.get(supervisor);
  assert.ok(reviewToken);
  const decision = await h.httpTransport(reviewToken).push({
    changes: [
      {
        ...lateIssue,
        table: "sync_conflict",
        op: "command",
        record_id: waiting.review_id,
        change_id: randomUUID(),
        fields: { kind: "accept", seen: waiting.record_version },
      },
    ],
  });
  assert.equal(decision.receipts[0]?.outcome, "applied");
  clock += 60_000;
  await h.sync.finalizeDue();
  assert.deepEqual(await stockAndCharge(), [{ ...charged, pending: false }]);
  assert.deepEqual(await api(tech, "GET", available), { serials: [] });
});
