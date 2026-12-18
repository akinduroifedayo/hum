import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { Change, PullResponse, PushResponse } from "@hum/sync";
import { dispatchEvents } from "../src/notifications.ts";
import { noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

test("stock movements apply once, settle late charges and keep site and cost history scoped", async (t) => {
  let clock = Date.now();
  const h = await startSyncHarness({ now: () => clock });
  t.after(() => h.close());
  const tech = await h.person("Example Movement Technician");
  const keeper = await h.person("Example Movement Keeper");
  const planner = await h.person("Example Movement Planner");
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
      code: "SEAL-1108",
      stock_unit: "each",
    });
    return { bin, part, location };
  });

  const tokens = new Map<string, string>();
  for (const person of [tech, keeper, planner, viewer, remote, h.admin])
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
      asset_id: null,
      location_id: fixture.location.id,
      title: "Fit example seal",
      work_type: "corrective",
      urgency: "normal",
    },
    201,
  );
  const path = `${sitePath}/part-issues`;
  async function receipt(
    quantity: number,
    cost: number,
    ref: string,
    partId = fixture.part.id,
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
          },
        ],
      },
    );
    assert.equal(booked.rows[0]?.status, "posted");
  }
  await receipt(5, 4, "example-1108-1");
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
    quantity: 6,
    work_order_id: order.id,
    seen_on_hand: 5,
  };
  await api(viewer, "POST", path, issue, 403);
  await api(remote, "POST", path, issue, 404);
  const made = await api<{
    issue: { amount: string };
    on_hand: number;
    needs_count: boolean;
  }>(tech, "POST", path, issue);
  assert.deepEqual(
    [made.issue.amount, made.on_hand, made.needs_count],
    ["24.0000", -1, true],
  );
  assert.deepEqual(await api(tech, "POST", path, issue), made);
  await api(tech, "POST", path, { ...issue, quantity: 3 }, 409);
  await receipt(2, 8, "example-1108-2");
  const flag = (
    await h.pool.query<{ needs_count: boolean }>(
      "SELECT needs_count FROM part_bin WHERE id = $1",
      [binId],
    )
  ).rows[0];
  assert.equal(flag?.needs_count, true);
  const afterReceipt = await h.pool.query(
    "SELECT on_hand, stock_value, average_cost, variance FROM part_site_cost WHERE site_id = $1 AND part_id = $2",
    [site.id, fixture.part.id],
  );
  assert.deepEqual(afterReceipt.rows[0], {
    on_hand: "1.000",
    stock_value: "8.0000",
    average_cost: "8.0000",
    variance: "4.0000",
  });

  const change: Change = {
    change_id: randomUUID(),
    table: "part_movement",
    op: "create",
    record_id: randomUUID(),
    site_id: site.id,
    base: {},
    fields: { issue_id: issueId, quantity: 2, seen_returned: 0 },
    made_at: new Date(clock - 120_000).toISOString(),
    made_offline: true,
  };
  const push = (person: string, changes: Change[]) =>
    api<PushResponse>(person, "POST", "/api/sync/push", { changes });
  assert.equal((await push(tech, [change])).receipts[0]?.outcome, "applied");
  assert.equal((await push(tech, [change])).receipts[0]?.replayed, true);
  const tampered = (
    await push(tech, [{ ...change, fields: { ...change.fields, quantity: 3 } }])
  ).receipts[0];
  assert.equal(tampered?.outcome, "refused");
  if (tampered?.outcome === "refused")
    assert.equal(tampered.reason, "change_id_taken");
  // A confirmed draft and a manual entry both persist as parts_used.
  // Preserve the original record while reconciling it with the physical issue.
  const history = [
    { name: "Example Seal", quantity: 6 },
    { name: "Other fitting", quantity: 1 },
  ];
  await withActor(h.pool, tech, async (tx) => {
    await createRecord(tx, "work_order_closeout", {
      id: order.id,
      site_id: site.id,
      parts_used: JSON.stringify(history),
    });
  });
  const list = await api<{
    issues: { remaining_quantity: number }[];
    closeout_parts: {
      typed_unmatched: typeof history;
      catalogue_parts: { quantity: number }[];
    };
  }>(viewer, "GET", `${path}?work_order_id=${order.id}`);
  assert.equal(list.issues[0]?.remaining_quantity, 4);
  assert.deepEqual(list.closeout_parts.typed_unmatched, [history[1]]);
  const original = await h.pool.query(
    "SELECT parts_used FROM work_order_closeout WHERE id = $1",
    [order.id],
  );
  assert.deepEqual(original.rows[0]?.parts_used, history);
  assert.equal(list.closeout_parts.catalogue_parts[0]?.quantity, 4);
  assert.deepEqual(
    await api(
      viewer,
      "GET",
      `${sitePath}/part-costs?work_order_id=${order.id}`,
    ),
    { currency: "EUR", parts_cost: "16.0000" },
  );
  const pull = await api<PullResponse>(tech, "POST", "/api/sync/pull", {
    cursors: {},
  });
  const synced = pull.pages
    .flatMap(({ rows }) => rows)
    .find(
      ({ table, row }) =>
        table === "part_movement" && row.id === change.record_id,
    );
  assert.equal(synced?.row.amount, "8.0000");
  const recorded = await h.pool.query(
    "SELECT table_name, created_by, after_value->>'amount' AS amount FROM audit_entry WHERE table_name = 'part_movement' AND record_id = $1",
    [change.record_id],
  );
  assert.deepEqual(recorded.rows, [
    { table_name: "part_movement", created_by: tech, amount: "8.0000" },
  ]);

  await api(planner, "POST", `/api/work-orders/${order.id}/cancel`, {
    from: "approved",
    reason: "Example change of plan",
  });
  const late = {
    ...change,
    record_id: randomUUID(),
    change_id: randomUUID(),
    fields: {
      part_bin_id: binId,
      quantity: 1,
      work_order_id: order.id,
    },
  };
  const result = (await push(tech, [late])).receipts[0];
  assert.equal(result?.outcome, "late");
  if (result?.outcome !== "late") throw Error("Missing late receipt");
  const decision: Change = {
    ...change,
    table: "sync_conflict",
    op: "command",
    record_id: result.review_id,
    change_id: randomUUID(),
    fields: {
      kind: "reject",
      reason: "Charge example bench",
      recharge: { cost_centre: "Example Bench" },
    },
  };
  assert.equal(
    (await push(h.admin, [decision])).receipts[0]?.outcome,
    "applied",
  );
  clock += 60_000;
  await h.sync.finalizeDue();
  const final = await h.pool.query(
    "SELECT pending, recharged_cost_centre FROM part_movement WHERE id = $1",
    [late.record_id],
  );
  assert.deepEqual(final.rows[0], {
    pending: false,
    recharged_cost_centre: "Example Bench",
  });
  assert.equal((await push(tech, [late])).receipts[0]?.replayed, true);

  const duplicateLate = (
    await push(tech, [{ ...late, change_id: randomUUID() }])
  ).receipts[0];
  assert.equal(duplicateLate?.outcome, "applied");

  const assets = await withActor(h.pool, h.admin, async (tx) => {
    const parent = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: fixture.location.id,
      name: "Example Frame",
    });
    const child = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: fixture.location.id,
      parent_id: parent.id,
      name: "Example Frame Drive",
    });
    return { parent, child };
  });
  const start = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
  }).format(new Date(clock - 5 * 86_400_000));
  const route = await api<{ open_work_order: { id: string } }>(
    planner,
    "POST",
    `${sitePath}/routes`,
    {
      location_id: fixture.location.id,
      title: "Example Inspection Round",
      interval_days: 10,
      start_on: start,
      lead_days: 7,
      checkpoints: [{ asset_id: assets.child.id }],
    },
    201,
  );
  const routeOrder = route.open_work_order.id;
  const checkpoint = (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM work_order_checkpoint WHERE work_order_id = $1 AND asset_id = $2",
      [routeOrder, assets.child.id],
    )
  ).rows[0];
  assert.ok(checkpoint);
  const reservationId = randomUUID();
  await api(
    planner,
    "POST",
    `/api/work-orders/${routeOrder}/part-reservations`,
    {
      kind: "reserve_part",
      reservation_id: reservationId,
      part_bin_id: binId,
      quantity: 2,
    },
  );
  await api(keeper, "POST", `/api/work-orders/${routeOrder}/part-kit/picks`, {
    pick_id: randomUUID(),
    reservation_id: reservationId,
    quantity: 1,
    staging_spot: "Example Stage",
  });
  const fromKit = {
    id: randomUUID(),
    part_bin_id: binId,
    quantity: 1,
    work_order_id: routeOrder,
    checkpoint_id: checkpoint.id,
  };
  const pickedIssue = await api<{
    issue: { amount: string; asset_id: string };
    on_hand: number;
  }>(tech, "POST", path, fromKit);
  assert.equal(pickedIssue.on_hand, 1);
  assert.equal(pickedIssue.issue.asset_id, assets.child.id);
  assert.deepEqual(await api(tech, "POST", path, fromKit), pickedIssue);
  const fromShelf = await api<{ on_hand: number }>(keeper, "POST", path, {
    ...fromKit,
    id: randomUUID(),
  });
  assert.equal(fromShelf.on_hand, 0);
  const consumed = await h.pool.query(
    "SELECT picked, issued, issued_from_picks, reserved, shortage FROM work_order_part_reservation WHERE id = $1",
    [reservationId],
  );
  assert.deepEqual(consumed.rows[0], {
    picked: "1.000",
    issued: "2.000",
    issued_from_picks: "1.000",
    reserved: "0.000",
    shortage: "0.000",
  });
  const routeAmount = (2 * Number(pickedIssue.issue.amount)).toFixed(4);
  for (const filter of [
    `asset_id=${assets.child.id}`,
    `asset_id=${assets.parent.id}`,
    `work_order_id=${routeOrder}`,
  ])
    assert.deepEqual(
      await api(viewer, "GET", `${sitePath}/part-costs?${filter}`),
      {
        parts_cost: routeAmount,
        currency: "EUR",
      },
    );
  assert.deepEqual(
    await api(
      viewer,
      "GET",
      `${sitePath}/part-costs?location_id=${fixture.location.id}`,
    ),
    {
      parts_cost: (16 + Number(routeAmount)).toFixed(4),
      currency: "EUR",
    },
  );

  const unpriced = await withActor(h.pool, h.admin, async (tx) => {
    const part = await createRecord(tx, "part", {
      site_id: site.id,
      organisation_id: site.organisation_id,
      name: "Example Unpriced Gasket",
      code: "GSK-1108",
      stock_unit: "each",
    });
    const bin = await createRecord(tx, "part_bin", {
      site_id: site.id,
      part_id: part.id,
      bin_id: fixture.bin.id,
      storeroom_id: (
        await tx.client.query<{ storeroom_id: string }>(
          "SELECT storeroom_id FROM storeroom_bin WHERE id = $1",
          [fixture.bin.id],
        )
      ).rows[0]?.storeroom_id,
    });
    return { part, bin };
  });
  const noCostIssue = await api<{
    issue: { id: string; no_cost: boolean; amount: string };
  }>(tech, "POST", path, {
    id: randomUUID(),
    part_bin_id: unpriced.bin.id,
    quantity: 2,
    cost_centre: "Example Bench",
    reason: "Fit sample gasket",
  });
  assert.equal(noCostIssue.issue.no_cost, true);
  assert.equal(noCostIssue.issue.amount, "0.0000");
  await receipt(3, 7, "example-1108-unpriced", unpriced.part.id);
  const noCostReturn = await api<{
    movement: { amount: string; variance: string; receipt_unit_cost: string };
  }>(keeper, "POST", `${path}/${noCostIssue.issue.id}/returns`, {
    id: randomUUID(),
    quantity: 1,
  });
  assert.deepEqual(
    [
      noCostReturn.movement.amount,
      noCostReturn.movement.variance,
      noCostReturn.movement.receipt_unit_cost,
    ],
    ["0.0000", "-7.0000", "7.0000"],
  );
  const noCostBook = (
    await h.pool.query(
      "SELECT on_hand, stock_value, average_cost, variance FROM part_site_cost WHERE site_id = $1 AND part_id = $2",
      [site.id, unpriced.part.id],
    )
  ).rows[0];
  assert.deepEqual(noCostBook, {
    on_hand: "2.000",
    stock_value: "14.0000",
    average_cost: "7.0000",
    variance: "7.0000",
  });

  await receipt(2, 4, "example-1108-shortage");
  const affected = (
    await api<{ work_order: { id: string } }>(
      planner,
      "POST",
      `${sitePath}/work-orders`,
      {
        asset_id: null,
        location_id: fixture.location.id,
        title: "Example Short Kit",
        work_type: "corrective",
        urgency: "normal",
      },
      201,
    )
  ).work_order.id;
  await api(planner, "PATCH", `/api/work-orders/${affected}`, {
    lead_id: tech,
  });
  await api(tech, "PUT", `/api/notification-settings?site=${site.id}`, {
    version: 0,
    choices: { work_parts_short: { push: true } },
    quiet: null,
    any_hour_urgent: false,
  });
  await h.pool.query(
    "UPDATE hum_event SET created_at = created_at - interval '5 minutes' WHERE kind = 'work_assigned' AND record_id = $1",
    [affected],
  );
  const affectedReservation = randomUUID();
  await api(planner, "POST", `/api/work-orders/${affected}/part-reservations`, {
    kind: "reserve_part",
    reservation_id: affectedReservation,
    part_bin_id: binId,
    quantity: 2,
  });
  const shortageIssue = {
    id: randomUUID(),
    part_bin_id: binId,
    quantity: 1,
    cost_centre: "Example Bench",
    reason: "Urgent repair",
  };
  await api(keeper, "POST", path, shortageIssue);
  await api(keeper, "POST", path, shortageIssue);
  const affectedLine = (
    await h.pool.query(
      "SELECT reserved, shortage FROM work_order_part_reservation WHERE id = $1",
      [affectedReservation],
    )
  ).rows[0];
  assert.deepEqual(affectedLine, { reserved: "1.000", shortage: "1.000" });
  const candidates = (await dispatchEvents(h.pool)).filter(
    ({ kind }) => kind === "work_parts_short",
  );
  assert.deepEqual(
    candidates.map(({ person_id }) => person_id),
    [tech],
  );
  const secondDelivery = (await dispatchEvents(h.pool)).filter(
    ({ kind }) => kind === "work_parts_short",
  );
  assert.deepEqual(secondDelivery, []);
  const shortageNotices = (
    await h.pool.query(
      "SELECT person_id::text FROM notification WHERE kind = 'work_parts_short' AND record_id = $1",
      [affected],
    )
  ).rows;
  assert.deepEqual(shortageNotices, [{ person_id: tech }]);
  await dispatchEvents(h.pool);
  const silent = await h.pool.query(
    "SELECT kind FROM notification WHERE kind IN ('work_parts_issued', 'work_parts_returned', 'part_issued', 'part_returned')",
  );
  assert.equal(silent.rowCount, 0);
});
