import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Change, PullResponse, PushResponse } from "@hum/sync";
import { dispatchEvents } from "../src/notifications.ts";
import {
  noCloseOutRequired,
  PASSWORD,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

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
    return { room, bin, part, location };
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
  assert.equal(
    (await push(tech, [{ ...change, before_restore: true }])).receipts[0]
      ?.replayed,
    true,
  );
  const tampered = (
    await push(tech, [
      {
        ...change,
        before_restore: true,
        fields: { ...change.fields, quantity: 3 },
      },
    ])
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
    { currency: "EUR", parts_cost: "16.0000", pending_parts_cost: "0.0000" },
  );
  const usageQuery = new URLSearchParams({
    storeroom_id: fixture.room.id,
    from: new Date(clock - 86_400_000).toISOString(),
    until: new Date(clock + 86_400_000).toISOString(),
    mode: "all",
  });
  const activity = await api<{
    usage: { issued: string; returned: string; net_used: string };
    movements: {
      kind: string;
      quantity: string;
      amount: string;
      currency: string;
      original_issue: { id: string } | null;
      work_order_id: string | null;
    }[];
  }>(viewer, "GET", `${sitePath}/parts/${fixture.part.id}/usage?${usageQuery}`);
  assert.deepEqual(activity.usage, {
    issued: "6.000",
    returned: "2.000",
    net_used: "4.000",
  });
  const opening = activity.movements.filter((m) => m.kind === "opening");
  assert.equal(opening.length, 2);
  const issued = activity.movements.find((m) => m.kind === "issue");
  const returned = activity.movements.find((m) => m.kind === "return");
  assert.deepEqual(
    [
      issued?.amount,
      returned?.amount,
      returned?.currency,
      returned?.original_issue?.id,
    ],
    ["24.0000", "8.0000", "EUR", issueId],
  );
  assert.equal(returned?.work_order_id, order.id);
  const onHand = await h.pool.query(
    "SELECT on_hand::text FROM part_bin WHERE id = $1",
    [binId],
  );
  assert.equal(onHand.rows[0]?.on_hand, "3.000");
  assert.equal(
    opening.reduce((total, entry) => total + Number(entry.quantity), 0) -
      Number(activity.usage.net_used),
    Number(onHand.rows[0]?.on_hand),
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
  const costPath = `${sitePath}/part-costs?work_order_id=${order.id}`;
  assert.deepEqual(await api(viewer, "GET", costPath), {
    currency: "EUR",
    parts_cost: "16.0000",
    pending_parts_cost: "5.3333",
  });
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
        pending_parts_cost: "0.0000",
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
      pending_parts_cost: "0.0000",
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

  await t.test(
    "#1109 late stale return posts once and requires a destination to reject",
    async () => {
      const holdRoles = (company: string | null, atSite: string[]) =>
        withActor(h.pool, h.admin, async (tx) => {
          const member = (
            await tx.client.query<{ id: string }>(
              "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
              [tech, site.id],
            )
          ).rows[0];
          assert.ok(member);
          await updateRecord(tx, "person", tech, { company_role: company });
          const held = await updateRecord(tx, "site_member", member.id, {
            roles: atSite,
          });
          return held.updated_at;
        });
      const heldSince = await holdRoles("Technician", ["Viewer"]);
      let madeAt: Date | undefined;
      do {
        madeAt = (
          await h.pool.query<{ now: Date }>("SELECT clock_timestamp() AS now")
        ).rows[0]?.now;
        assert.ok(madeAt);
      } while (madeAt.getTime() <= heldSince.getTime());
      const returning = {
        ...change,
        record_id: randomUUID(),
        change_id: randomUUID(),
        made_at: madeAt.toISOString(),
      };
      const lateReturn = (await push(tech, [returning])).receipts[0];
      await holdRoles(null, ["Technician"]);
      assert.equal(lateReturn?.outcome, "late");
      if (lateReturn?.outcome !== "late") throw Error("Missing late return");
      assert.deepEqual(lateReturn.conflicts, []);
      assert.equal((await push(tech, [returning])).receipts[0]?.replayed, true);
      const retry = (
        await push(tech, [{ ...returning, change_id: randomUUID() }])
      ).receipts[0];
      assert.equal(retry?.outcome, "late");
      assert.equal(retry.review_id, lateReturn.review_id);
      const history = await h.pool.query(
        "SELECT route FROM sync_conflict WHERE record_id = $1",
        [returning.record_id],
      );
      assert.deepEqual(history.rows, [{ route: "review_queue" }]);
      const settings = await api<{ events: { kind: string }[] }>(
        h.admin,
        "GET",
        `/api/notification-settings?site=${site.id}`,
      );
      assert.equal(
        settings.events.some(({ kind }) => kind === "review_entry_waiting"),
        false,
      );
      const waitingPath = `/api/notifications/waiting?site=${site.id}`;
      type Waiting = {
        review: { count: number } | null;
        conflicts: { count: number } | null;
      };
      assert.equal(
        (await api<Waiting>(h.admin, "GET", waitingPath)).review?.count,
        1,
      );
      assert.equal(
        (await api<Waiting>(tech, "GET", waitingPath)).conflicts?.count,
        1,
      );
      for (const person of [tech, viewer, remote])
        assert.equal(
          (await api<Waiting>(person, "GET", waitingPath)).review,
          null,
        );
      for (let attempt = 0; attempt < 2; attempt++)
        assert.equal(
          (await dispatchEvents(h.pool)).some(
            (notice) => notice.kind === "review_entry_waiting",
          ),
          false,
        );
      const reviewEvents = await h.pool.query(
        `SELECT e.dispatched_at IS NOT NULL AS dispatched,
           (SELECT count(*)::int FROM notification WHERE record_id = $1) AS inbox_rows
         FROM hum_event e WHERE e.kind = 'review_entry_waiting' AND e.record_id = $1`,
        [lateReturn.review_id],
      );
      assert.deepEqual(reviewEvents.rows, [
        { dispatched: true, inbox_rows: 0 },
      ]);
      type StockReview = {
        review: {
          row: { id: string };
          author?: { roles: string[]; guest: boolean } | null;
          record: { current_fields: Record<string, unknown> } | null;
        }[];
      };
      const reviewFor = async (person: string) =>
        (
          await api<StockReview>(person, "GET", `${sitePath}/conflicts`)
        ).review.find(({ row }) => row.id === lateReturn.review_id);
      const stockFields = (await reviewFor(h.admin))?.record?.current_fields;
      assert.equal(stockFields?.issue_id, issueId);
      assert.equal(stockFields?.amount, "8.0000");
      assert.equal(stockFields?.currency, "EUR");
      assert.equal(stockFields?.pending, true);
      assert.match(String(stockFields?.work_order_code ?? ""), /^WO/);
      assert.deepEqual((await reviewFor(h.admin))?.author, {
        roles: ["Viewer", "Technician"],
        guest: false,
      });
      const hidden = await reviewFor(viewer);
      assert.ok(hidden);
      assert.equal(hidden.author, null);
      assert.equal(
        (await reviewFor(viewer))?.record?.current_fields.amount,
        undefined,
      );
      const reject = {
        ...decision,
        record_id: lateReturn.review_id,
        fields: { kind: "reject", reason: "Credit the example asset" },
      };
      assert.equal(
        (await push(viewer, [{ ...reject, change_id: randomUUID() }]))
          .receipts[0]?.outcome,
        "refused",
      );
      assert.equal(
        (await push(h.admin, [{ ...reject, change_id: randomUUID() }]))
          .receipts[0]?.outcome,
        "refused",
      );
      assert.deepEqual(await api(viewer, "GET", costPath), {
        currency: "EUR",
        parts_cost: "16.0000",
        pending_parts_cost: "-8.0000",
      });
      assert.equal(
        (
          await push(h.admin, [
            {
              ...reject,
              change_id: randomUUID(),
              fields: {
                ...reject.fields,
                recharge: { asset_id: assets.child.id },
              },
            },
          ])
        ).receipts[0]?.outcome,
        "applied",
      );
      clock += 60_000;
      await h.sync.finalizeDue();
      const reviewPull = async (person: string) =>
        (
          await api<PullResponse>(person, "POST", "/api/sync/pull", {
            cursors: {},
          })
        ).pages
          .flatMap(({ rows }) => rows)
          .find(
            ({ table, row }) =>
              table === "sync_conflict" && row.id === lateReturn.review_id,
          );
      assert.equal(
        (await reviewPull(tech))?.row.reject_reason,
        reject.fields.reason,
      );
      assert.equal((await reviewPull(viewer))?.row.reject_reason ?? null, null);
      assert.equal(await reviewPull(remote), undefined);
      const auditPath = `${sitePath}/audit?record=${order.id}&table=work_order`;
      const hasRejection = async (person: string) =>
        JSON.stringify(await api(person, "GET", auditPath)).includes(
          reject.fields.reason,
        );
      assert.equal(await hasRejection(tech), true);
      assert.equal(await hasRejection(h.admin), true);
      assert.equal(await hasRejection(viewer), false);
      const activity = JSON.stringify(await api(viewer, "GET", auditPath));
      assert.match(activity, /PRT-0001 Example Seal/);
      assert.match(activity, /Example Store · Example Bin/);
      assert.doesNotMatch(activity, /Not available/);
      const posted = await h.pool.query(
        `SELECT m.pending, m.recharged_asset_id, w.status,
        (SELECT sum(quantity)::text FROM part_movement WHERE issue_id = $2) AS returned
        FROM part_movement m JOIN work_order w ON w.id = m.work_order_id WHERE m.id = $1`,
        [returning.record_id, issueId],
      );
      assert.deepEqual(posted.rows, [
        {
          pending: false,
          recharged_asset_id: assets.child.id,
          status: "cancelled",
          returned: "4.000",
        },
      ]);
      assert.deepEqual(await api(viewer, "GET", costPath), {
        currency: "EUR",
        parts_cost: "16.0000",
        pending_parts_cost: "0.0000",
      });
    },
  );

  await t.test(
    "#1109 accepting a late charge preserves a cancelled PM cycle outcome",
    async () => {
      await api(planner, "POST", `/api/work-orders/${routeOrder}/cancel`, {
        from: "approved",
        reason: "Example round skipped",
      });
      const outcome = async () =>
        (
          await h.pool.query(
            `SELECT o.* FROM pm_cycle_outcome o JOIN work_order w ON w.pm_id = o.pm_id
       WHERE w.id = $1 ORDER BY o.cycle_index`,
            [routeOrder],
          )
        ).rows;
      const before = await outcome();
      assert.equal(before.length, 1);
      assert.equal(before[0]?.outcome, "skipped");
      const routeIssue = {
        ...late,
        record_id: randomUUID(),
        change_id: randomUUID(),
        fields: {
          ...late.fields,
          work_order_id: routeOrder,
          checkpoint_id: checkpoint.id,
        },
      };
      const review = (await push(tech, [routeIssue])).receipts[0];
      assert.equal(review?.outcome, "late");
      if (review?.outcome !== "late") throw Error("Missing late PM charge");
      assert.equal(
        (
          await push(h.admin, [
            {
              ...decision,
              change_id: randomUUID(),
              record_id: review.review_id,
              fields: { kind: "accept", seen: review.record_version },
            },
          ])
        ).receipts[0]?.outcome,
        "applied",
      );
      clock += 60_000;
      await h.sync.finalizeDue();
      assert.deepEqual(await outcome(), before);
      const posted = await h.pool.query(
        `SELECT w.status, m.pending FROM work_order w JOIN part_movement m ON m.work_order_id = w.id
       WHERE m.id = $1`,
        [routeIssue.record_id],
      );
      assert.deepEqual(posted.rows, [{ status: "cancelled", pending: false }]);
    },
  );

  await t.test(
    "#1109 contractor expiry preserves the stock permission boundary",
    async () => {
      const { guest, link } = await api<{
        guest: { id: string };
        link: { token: string };
      }>(
        planner,
        "POST",
        `${sitePath}/guests`,
        {
          name: "Example Stock Contractor",
          email: "stock.contractor@example.test",
          ends_on: "2099-12-31",
        },
        201,
      );
      const { token } = await api<{ token: string }>(
        guest.id,
        "POST",
        `/api/links/${link.token}`,
        {
          password: PASSWORD,
          client: "phone",
          device_id: randomUUID(),
        },
      );
      tokens.set(guest.id, token);
      await api(planner, "PATCH", `/api/work-orders/${affected}`, {
        lead_id: tech,
        assignee_ids: [guest.id],
      });
      const stock = {
        ...late,
        record_id: randomUUID(),
        change_id: randomUUID(),
        access: 0,
        fields: { ...late.fields, work_order_id: affected },
        made_at: new Date(Date.now() - 4 * 86_400_000).toISOString(),
      };
      assert.equal(
        (await push(guest.id, [stock])).receipts[0]?.outcome,
        "refused",
      );
      await withActor(h.pool, "system:migration", (tx) =>
        tx.client.query(
          "UPDATE site_guest SET ends_on = current_date - 2 WHERE person_id = $1",
          [guest.id],
        ),
      );
      const expired = await api(
        guest.id,
        "POST",
        "/api/sync/pull",
        { cursors: {} },
        401,
      );
      assert.deepEqual(expired, {
        error: "guest_access_ended",
        reason: "end_date",
      });
      const expiredStock = { ...stock, change_id: randomUUID() };
      const queued = await api<PushResponse>(
        guest.id,
        "POST",
        "/api/sync/ended-guest",
        { changes: [expiredStock] },
      );
      assert.deepEqual(queued.receipts, []);
      const records = await h.pool.query(
        `SELECT id FROM part_movement WHERE id = $1
       UNION ALL SELECT id FROM sync_conflict WHERE table_name = 'part_movement' AND record_id = $1`,
        [stock.record_id],
      );
      assert.deepEqual(records.rows, []);
    },
  );

  await t.test(
    "#1109 seen completion posts normally and accepting on Closed reopens",
    async () => {
      const supervisor = await h.person("Example Movement Supervisor");
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: site.id,
          person_id: supervisor,
          roles: ["Supervisor"],
        }),
      );
      tokens.set(supervisor, (await h.signIn(supervisor)).token);
      const asset = await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "asset", {
          site_id: site.id,
          location_id: fixture.location.id,
          name: "Example Retired Pump",
        }),
      );
      const created = await api<{ work_order: { id: string } }>(
        planner,
        "POST",
        `${sitePath}/work-orders`,
        {
          asset_id: asset.id,
          location_id: null,
          title: "Fit another example seal",
          work_type: "corrective",
          urgency: "normal",
        },
        201,
      );
      const id = created.work_order.id;
      const work = `/api/work-orders/${id}`;
      await api(planner, "POST", `${work}/plan`, { from: "approved" });
      await readyToSchedule(h.pool, planner, id);
      await api(planner, "POST", `${work}/schedule`, { from: "planned" });
      await api(tech, "POST", `${work}/start`, { from: "scheduled" });
      const schedule = await h.pool.query<{ week_start: string }>(
        "SELECT date_trunc('week', scheduled_day::timestamp)::date::text AS week_start FROM work_order WHERE id = $1",
        [id],
      );
      const week = schedule.rows[0]?.week_start;
      assert.ok(week);
      const weekPath = `${sitePath}/weeks/${week}`;
      const lock = await api<{ week: { locked: boolean } }>(
        planner,
        "POST",
        `${weekPath}/lock`,
      );
      assert.ok(lock.week);
      const whileLocked = {
        ...late,
        record_id: randomUUID(),
        change_id: randomUUID(),
        fields: { ...late.fields, work_order_id: id },
      };
      assert.equal(
        (await push(tech, [whileLocked])).receipts[0]?.outcome,
        "applied",
      );
      await api(supervisor, "POST", `${work}/complete`, {
        from: "in_progress",
      });
      const status = await h.pool.query<{ version: number }>(
        "SELECT (field_versions->>'status')::int AS version FROM work_order WHERE id = $1",
        [id],
      );
      const seen = status.rows[0]?.version;
      assert.ok(seen);
      const issueAfter = (seen_status: number): Change => ({
        ...late,
        change_id: randomUUID(),
        record_id: randomUUID(),
        seen_status,
        fields: { ...late.fields, work_order_id: id, seen_on_hand: 99 },
      });
      assert.equal(
        (await push(tech, [issueAfter(seen)])).receipts[0]?.outcome,
        "applied",
      );
      const restored = (
        await push(tech, [{ ...issueAfter(seen), before_restore: true }])
      ).receipts[0];
      assert.equal(restored?.outcome, "late");
      const future = (await push(tech, [issueAfter(seen + 1)])).receipts[0];
      assert.equal(
        future?.outcome,
        "late",
        "A status version ahead of a restored Complete cannot prove it was seen",
      );
      const unseen = (await push(tech, [issueAfter(seen - 1)])).receipts[0];
      assert.equal(unseen?.outcome, "late");
      await api(supervisor, "POST", `${work}/close`, { from: "complete" });
      const closedIssue = issueAfter(seen);
      const closed = (await push(tech, [closedIssue])).receipts[0];
      assert.equal(closed?.outcome, "late");
      if (closed?.outcome !== "late") throw Error("Missing closed late entry");
      assert.equal(
        (
          await push(supervisor, [
            {
              ...decision,
              change_id: randomUUID(),
              record_id: closed.review_id,
              fields: { kind: "accept", seen: closed.record_version },
            },
          ])
        ).receipts[0]?.outcome,
        "applied",
      );
      clock += 60_000;
      await h.sync.finalizeDue();
      const reopened = await h.pool.query(
        `SELECT w.status, e.reason, m.pending FROM work_order w
       JOIN work_order_event e ON e.work_order_id = w.id
       JOIN part_movement m ON m.work_order_id = w.id
       WHERE m.id = $1 ORDER BY e.sync_seq DESC LIMIT 1`,
        [closedIssue.record_id],
      );
      assert.deepEqual(reopened.rows, [
        {
          status: "in_progress",
          reason: "Late offline entry",
          pending: false,
        },
      ]);
      await api(supervisor, "POST", `${work}/complete`, {
        from: "in_progress",
      });
      await api(supervisor, "POST", `${work}/close`, { from: "complete" });
      await api(h.admin, "POST", `/api/assets/${asset.id}/retire`, {
        reason: "Example pump was replaced",
        children: "move_up",
        child_ids: [],
      });
      const retiredIssue = issueAfter(seen);
      const retired = (await push(tech, [retiredIssue])).receipts[0];
      assert.equal(retired?.outcome, "late");
      if (retired?.outcome !== "late")
        throw Error("Missing retired late entry");
      assert.equal(
        (
          await push(supervisor, [
            {
              ...decision,
              change_id: randomUUID(),
              record_id: retired.review_id,
              fields: { kind: "accept", seen: retired.record_version },
            },
          ])
        ).receipts[0]?.outcome,
        "applied",
      );
      clock += 60_000;
      await h.sync.finalizeDue();
      const kept = await h.pool.query(
        `SELECT w.status, m.pending, c.late_reason FROM work_order w
         JOIN part_movement m ON m.work_order_id = w.id
         JOIN sync_conflict c ON c.record_id = m.id AND c.table_name = 'part_movement'
         WHERE m.id = $1`,
        [retiredIssue.record_id],
      );
      assert.deepEqual(kept.rows, [
        {
          status: "closed",
          pending: false,
          late_reason: "retired",
        },
      ]);
    },
  );

  await t.test(
    "#1109 a separately credited return settles while its issue awaits review",
    async () => {
      const issue = {
        ...late,
        record_id: randomUUID(),
        change_id: randomUUID(),
      };
      const issueReview = (await push(tech, [issue])).receipts[0];
      assert.equal(issueReview?.outcome, "late");
      if (issueReview?.outcome !== "late") throw Error("Missing issue review");
      const returning = {
        ...issue,
        record_id: randomUUID(),
        change_id: randomUUID(),
        fields: { issue_id: issue.record_id, quantity: 1 },
      };
      const returnReview = (await push(tech, [returning])).receipts[0];
      assert.equal(returnReview?.outcome, "late");
      if (returnReview?.outcome !== "late")
        throw Error("Missing return review");

      const stock = async () =>
        (
          await h.pool.query(
            "SELECT on_hand FROM part_site_cost WHERE site_id = $1 AND part_id = $2",
            [site.id, fixture.part.id],
          )
        ).rows;
      const stockBefore = await stock();
      assert.equal(stockBefore.length, 1);
      assert.equal((await push(tech, [returning])).receipts[0]?.replayed, true);
      const assetCosts = `${sitePath}/part-costs?asset_id=${assets.child.id}`;
      type Cost = { parts_cost: string; pending_parts_cost: string };
      const before = await api<Cost>(viewer, "GET", assetCosts);
      const rejected = (
        await push(h.admin, [
          {
            ...decision,
            record_id: returnReview.review_id,
            change_id: randomUUID(),
            fields: {
              kind: "reject",
              reason: "Credit the example asset",
              recharge: { asset_id: assets.child.id },
            },
          },
        ])
      ).receipts[0];
      assert.equal(rejected?.outcome, "applied");
      clock += 60_000;
      await h.sync.finalizeDue();
      const {
        rows: [posted],
      } = await h.pool.query(
        `SELECT m.pending, i.pending AS issue_pending, m.amount::text,
        c.status, c.resolution, m.recharged_asset_id, ic.status AS issue_status
       FROM part_movement m JOIN part_movement i ON i.id = m.issue_id
       JOIN sync_conflict c ON c.id = $2
       JOIN sync_conflict ic ON ic.id = $3 WHERE m.id = $1`,
        [returning.record_id, returnReview.review_id, issueReview.review_id],
      );
      assert.ok(posted);
      assert.deepEqual(posted, {
        pending: false,
        issue_pending: true,
        amount: "4.0000",
        status: "resolved",
        resolution: "rejected",
        recharged_asset_id: assets.child.id,
        issue_status: "open",
      });
      assert.deepEqual(await stock(), stockBefore);
      assert.deepEqual(await api<Cost>(viewer, "GET", assetCosts), {
        ...before,
        parts_cost: (Number(before.parts_cost) - Number(posted.amount)).toFixed(
          4,
        ),
      });
    },
  );
});
