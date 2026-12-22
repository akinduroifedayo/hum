import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { createLabourService } from "../src/labour.ts";
import {
  noCloseOutRequired,
  noonZone,
  startSyncHarness,
} from "./sync-harness.ts";

test("all four cost reads agree across stock issues, returns, pending, re-charges, direct charges and checkpoint parts (#1121)", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());

  const manager = await h.person("Example Cost Manager");
  const supervisor = await h.person("Example Cost Supervisor");
  const issuer = await h.person("Example Stock Issuer");
  const receiver = await h.person("Example Return Receiver");
  const now = new Date();
  const site = await h.createSite(
    "Example Cost Site",
    [manager],
    ["Manager", "Planner"],
    noonZone(now),
  );
  await noCloseOutRequired(h.pool, site.id);

  const labour = createLabourService({ pool: h.pool });
  const day = now.toISOString().slice(0, 10);
  const period = { from: day, to: day };
  const at = (hour: number) => {
    const instant = new Date(now);
    instant.setUTCHours(now.getUTCHours() + hour - 12, 0, 0, 0);
    return instant.toISOString();
  };

  const fixture = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [supervisor, "Supervisor"],
      [issuer, "Technician"],
      [receiver, "Storekeeper"],
    ])
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });

    const locA = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Example Hall A",
    });
    const locB = await createRecord(tx, "location", {
      site_id: site.id,
      parent_id: locA.id,
      name: "Example Hall B",
    });
    const assetA = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: locA.id,
      name: "Example Pump A",
    });
    const assetChild = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: locA.id,
      parent_id: assetA.id,
      name: "Example Seal Housing",
    });
    const assetB = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: locB.id,
      name: "Example Motor B",
    });
    const room = await createRecord(tx, "storeroom", {
      site_id: site.id,
      name: "Example Main Stores",
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      name: "A1",
    });
    const seal = await createRecord(tx, "part", {
      site_id: site.id,
      organisation_id: site.organisation_id,
      name: "Example Seal Kit",
      code: "PRT-SEAL",
      stock_unit: "each",
    });
    const hose = await createRecord(tx, "part", {
      site_id: site.id,
      organisation_id: site.organisation_id,
      name: "Example Hose",
      code: "PRT-HOSE",
      stock_unit: "m",
    });
    const sealBin = await createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      bin_id: bin.id,
      part_id: seal.id,
      on_hand: "50.000",
    });
    const hoseBin = await createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      bin_id: bin.id,
      part_id: hose.id,
      on_hand: "50.000",
    });

    // Work order on assetA with a follow-up child work order (card must exclude follow-up).
    const woMain = await createRecord(tx, "work_order", {
      site_id: site.id,
      asset_id: assetA.id,
      code: "WO-1109",
      title: "Example Seal Replacement",
      status: "approved",
      work_type: "corrective",
      lead_id: issuer,
      urgency: "normal",
      priority: 3,
      target_from: at(2),
      finish_by: at(12),
    });
    const woFollowUp = await createRecord(tx, "work_order", {
      site_id: site.id,
      asset_id: assetChild.id,
      follow_up_of: woMain.id,
      code: "WO-1110",
      title: "Example Follow-up Inspection",
      status: "approved",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: at(2),
      finish_by: at(12),
    });

    return {
      locA,
      locB,
      assetA,
      assetChild,
      assetB,
      seal,
      hose,
      sealBin,
      hoseBin,
      woMain,
      woFollowUp,
    };
  });

  // Route work order at locA with a checkpoint on assetB (in locB), created via the routes API.
  const managerToken = (await h.signIn(manager)).token;
  const routeRes = await h.app.request(`/api/sites/${site.id}/routes`, {
    method: "POST",
    headers: {
      ...h.bearer(managerToken),
      "content-type": "application/json",
      origin: "https://hum.example.test",
    },
    body: JSON.stringify({
      location_id: fixture.locA.id,
      title: "Example Route Check",
      interval_days: 10,
      start_on: new Date(Date.now() - 5 * 86_400_000)
        .toISOString()
        .slice(0, 10),
      lead_days: 7,
      checkpoints: [{ asset_id: fixture.assetB.id }],
    }),
  });
  const routeBody = (await routeRes.json()) as {
    open_work_order: { id: string };
  };
  assert.equal(routeRes.status, 201, JSON.stringify(routeBody));
  const woRoute = routeBody.open_work_order;
  const checkpoint = (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM work_order_checkpoint WHERE work_order_id = $1 AND asset_id = $2",
      [woRoute.id, fixture.assetB.id],
    )
  ).rows[0];
  assert.ok(checkpoint);

  // Labour rate & finished time on woMain ($50) and woRoute ($100 at locA).
  const adminToken = (await h.signIn(h.admin)).token;
  const rateRes = await h.app.request(`/api/sites/${site.id}/labour-rates`, {
    method: "POST",
    headers: {
      ...h.bearer(adminToken),
      "content-type": "application/json",
      origin: "https://hum.example.test",
    },
    body: JSON.stringify({
      target: { kind: "site_default" },
      rate: "50.00",
      from: day,
    }),
  });
  assert.equal(rateRes.status, 200, await rateRes.text());
  const assignRoute = await h.app.request(`/api/work-orders/${woRoute.id}`, {
    method: "PATCH",
    headers: {
      ...h.bearer(managerToken),
      "content-type": "application/json",
      origin: "https://hum.example.test",
    },
    body: JSON.stringify({ lead_id: issuer }),
  });
  assert.equal(assignRoute.status, 200, await assignRoute.text());
  const issuerToken = (await h.signIn(issuer)).token;
  const addTime = async (workOrderId: string, hours: number) => {
    const res = await h.app.request(`/api/work-orders/${workOrderId}/time`, {
      method: "POST",
      headers: {
        ...h.bearer(issuerToken),
        "content-type": "application/json",
        origin: "https://hum.example.test",
      },
      body: JSON.stringify({
        kind: "manual",
        started_at: at(2),
        ended_at: at(2 + hours),
      }),
    });
    assert.equal(res.status, 201, await res.text());
  };
  await addTime(fixture.woMain.id, 1); // $50.00 on woMain (assetA, locA)
  await addTime(woRoute.id, 2); // $100.00 on woRoute (locA only, NOT assetB)

  // 1. Issue 2 Seal Kits ($16.00) on woMain by `issuer`.
  const issue1 = await withActor(h.pool, issuer, (tx) =>
    createRecord(tx, "part_movement", {
      id: randomUUID(),
      site_id: site.id,
      part_id: fixture.seal.id,
      part_bin_id: fixture.sealBin.id,
      work_order_id: fixture.woMain.id,
      asset_id: fixture.assetA.id,
      location_id: fixture.locA.id,
      quantity: "2.000",
      unit_cost: "8.0000",
      amount: "16.0000",
      currency: "EUR",
      no_cost: false,
      made_at: at(4),
      pending: false,
    }),
  );

  // 2. Pending late issue of 1 Seal Kit ($8.00) on woMain -> MUST count until settled/re-charged!
  await withActor(h.pool, issuer, (tx) =>
    createRecord(tx, "part_movement", {
      id: randomUUID(),
      site_id: site.id,
      part_id: fixture.seal.id,
      part_bin_id: fixture.sealBin.id,
      work_order_id: fixture.woMain.id,
      asset_id: fixture.assetA.id,
      location_id: fixture.locA.id,
      quantity: "1.000",
      unit_cost: "8.0000",
      amount: "8.0000",
      currency: "EUR",
      no_cost: false,
      made_at: at(5),
      pending: true,
    }),
  );

  // 3. Rejected late return of 1 Seal Kit ($8.00) recorded by `receiver`, credited to assetB!
  //    Must NOT reduce woMain (still $24.00); must credit assetB directly (-$8.00) and attribute
  //    issuer as `issuer` (original issuer), NOT `receiver`!
  await withActor(h.pool, receiver, (tx) =>
    createRecord(tx, "part_movement", {
      id: randomUUID(),
      site_id: site.id,
      part_id: fixture.seal.id,
      part_bin_id: fixture.sealBin.id,
      issue_id: issue1.id,
      work_order_id: fixture.woMain.id,
      asset_id: fixture.assetA.id,
      location_id: fixture.locA.id,
      quantity: "1.000",
      unit_cost: "8.0000",
      amount: "8.0000",
      receipt_unit_cost: "8.0000",
      currency: "EUR",
      no_cost: false,
      made_at: at(6),
      pending: false,
      recharged_asset_id: fixture.assetB.id,
      recharged_location_id: fixture.locB.id,
    }),
  );

  // 4. Follow-up WO on assetChild: fractional issue 1.5 m ($15.0040) + return 0.5 m ($5.0000)
  //    + tiny issue ($0.0040) so rounding ONCE on the sum yields $10.01 (not $10.00).
  const hoseIssue = await withActor(h.pool, issuer, (tx) =>
    createRecord(tx, "part_movement", {
      id: randomUUID(),
      site_id: site.id,
      part_id: fixture.hose.id,
      part_bin_id: fixture.hoseBin.id,
      work_order_id: fixture.woFollowUp.id,
      asset_id: fixture.assetChild.id,
      location_id: fixture.locA.id,
      quantity: "1.500",
      unit_cost: "10.0027",
      amount: "15.0040",
      currency: "EUR",
      no_cost: false,
      made_at: at(7),
      pending: false,
    }),
  );
  await withActor(h.pool, receiver, (tx) =>
    createRecord(tx, "part_movement", {
      id: randomUUID(),
      site_id: site.id,
      part_id: fixture.hose.id,
      part_bin_id: fixture.hoseBin.id,
      issue_id: hoseIssue.id,
      work_order_id: fixture.woFollowUp.id,
      asset_id: fixture.assetChild.id,
      location_id: fixture.locA.id,
      quantity: "0.500",
      unit_cost: "10.0027",
      amount: "5.0000",
      receipt_unit_cost: "10.0027",
      currency: "EUR",
      no_cost: false,
      made_at: at(8),
      pending: false,
    }),
  );
  await withActor(h.pool, issuer, (tx) =>
    createRecord(tx, "part_movement", {
      id: randomUUID(),
      site_id: site.id,
      part_id: fixture.hose.id,
      part_bin_id: fixture.hoseBin.id,
      work_order_id: fixture.woFollowUp.id,
      asset_id: fixture.assetChild.id,
      location_id: fixture.locA.id,
      quantity: "0.001",
      unit_cost: "4.0000",
      amount: "0.0040",
      currency: "EUR",
      no_cost: false,
      made_at: at(9),
      pending: false,
    }),
  );

  // 5. Direct-to-asset issue ($20.00) on assetB.
  await withActor(h.pool, issuer, (tx) =>
    createRecord(tx, "part_movement", {
      id: randomUUID(),
      site_id: site.id,
      part_id: fixture.seal.id,
      part_bin_id: fixture.sealBin.id,
      asset_id: fixture.assetB.id,
      location_id: fixture.locB.id,
      reason: "Preventive bench swap",
      quantity: "2.500",
      unit_cost: "8.0000",
      amount: "20.0000",
      currency: "EUR",
      no_cost: false,
      made_at: at(10),
      pending: false,
    }),
  );

  // 6. Checkpoint part ($12.00) on woRoute for assetB (in locB).
  await withActor(h.pool, issuer, (tx) =>
    createRecord(tx, "part_movement", {
      id: randomUUID(),
      site_id: site.id,
      part_id: fixture.hose.id,
      part_bin_id: fixture.hoseBin.id,
      work_order_id: woRoute.id,
      checkpoint_id: checkpoint.id,
      asset_id: fixture.assetB.id,
      location_id: fixture.locB.id,
      quantity: "1.200",
      unit_cost: "10.0000",
      amount: "12.0000",
      currency: "EUR",
      no_cost: false,
      made_at: at(11),
      pending: false,
    }),
  );

  // --- Read 1: Work order cost cards (this order only, not follow-ups) ---
  const mainCard = await labour.cost(manager, fixture.woMain.id);
  assert.ok("parts" in mainCard, JSON.stringify(mainCard));
  assert.deepEqual(mainCard.parts, { amount: "24.00", lines: 2 });
  assert.equal(mainCard.total, "74.00"); // $50 labour + $24 parts
  assert.equal(mainCard.part_lines?.length, 2);

  const followCard = await labour.cost(manager, fixture.woFollowUp.id);
  assert.ok("parts" in followCard, JSON.stringify(followCard));
  assert.deepEqual(followCard.parts, { amount: "10.01", lines: 3 });
  assert.equal(followCard.total, "10.01");
  const returnLine = followCard.part_lines?.find((l) => l.returned);
  assert.ok(returnLine);
  assert.equal(returnLine.issuer, "Example Stock Issuer"); // original issuer, not receiver
  assert.equal(returnLine.quantity, 0.5);
  assert.equal(returnLine.amount, "-5.0000");

  const routeCard = await labour.cost(manager, woRoute.id);
  assert.ok("parts" in routeCard, JSON.stringify(routeCard));
  assert.deepEqual(routeCard.parts, { amount: "12.00", lines: 1 });
  assert.equal(routeCard.total, "112.00"); // $100 labour + $12 checkpoint part

  // --- Read 2: Period totals (asset and location) ---
  // assetA tree (assetA + assetChild): $50 labour + $24 woMain parts + $10.01 woFollowUp parts = $84.01
  const assetACost = await labour.assetCost(manager, fixture.assetA.id, period);
  assert.ok("parts" in assetACost, JSON.stringify(assetACost));
  assert.deepEqual(assetACost.parts, { amount: "34.01", lines: 5 });
  assert.deepEqual(assetACost.direct, { amount: "0.00", lines: 0 });
  assert.equal(assetACost.total, "84.01");
  assert.equal(assetACost.work_orders, 2);

  // assetB: checkpoint part ($12) + direct issue ($20) + re-charged return (-$8) = $24.00 parts, $12.00 direct, NO route labour!
  const assetBCost = await labour.assetCost(manager, fixture.assetB.id, period);
  assert.ok("parts" in assetBCost, JSON.stringify(assetBCost));
  assert.equal(assetBCost.labour.amount, "0.00");
  assert.deepEqual(assetBCost.parts, { amount: "24.00", lines: 3 });
  assert.deepEqual(assetBCost.direct, { amount: "12.00", lines: 2 });
  assert.equal(assetBCost.total, "24.00");
  assert.equal(assetBCost.work_orders, 1);

  // locA (parent of locB): woMain ($50 + $24) + woFollowUp ($10.01) + woRoute ($100 + $12 checkpoint, counted ONCE!) + assetB direct ($20 - $8 = $12) = $208.01
  const locACost = await labour.locationCost(manager, fixture.locA.id, period);
  assert.ok("parts" in locACost, JSON.stringify(locACost));
  assert.equal(locACost.labour.amount, "150.00");
  assert.deepEqual(locACost.parts, { amount: "58.01", lines: 8 });
  assert.deepEqual(locACost.direct, { amount: "12.00", lines: 2 });
  assert.equal(locACost.total, "208.01");

  // locB: assetB's checkpoint part ($12) + direct ($20 - $8 = $12) = $24.00 (agrees with assetB!)
  const locBCost = await labour.locationCost(manager, fixture.locB.id, period);
  assert.ok("parts" in locBCost, JSON.stringify(locBCost));
  assert.equal(locBCost.labour.amount, "0.00");
  assert.deepEqual(locBCost.parts, { amount: "24.00", lines: 3 });
  assert.deepEqual(locBCost.direct, { amount: "12.00", lines: 2 });
  assert.equal(locBCost.total, "24.00");

  // --- Read 3 & 4: periodWorkOrders + assetCostLines agree with assetCost ---
  const linesA = await labour.assetCostLines(
    manager,
    fixture.assetA.id,
    period,
    { scope: null, kind: null, cursor: null },
  );
  assert.ok("scopes" in linesA, JSON.stringify(linesA));
  assert.deepEqual(linesA.scopes, [
    { asset_id: fixture.assetA.id, total: "74.00" },
    { asset_id: fixture.assetChild.id, total: "10.01" },
  ]);

  const linesB = await labour.assetCostLines(
    manager,
    fixture.assetB.id,
    period,
    { scope: null, kind: null, cursor: null },
  );
  assert.ok("scopes" in linesB, JSON.stringify(linesB));
  assert.deepEqual(linesB.scopes, [
    { asset_id: fixture.assetB.id, total: "24.00" },
  ]);
  const directGroup = linesB.groups.find((g) => g.work_order === null);
  assert.ok(directGroup && directGroup.kind === "parts");
  assert.equal(directGroup.amount, "12.00");
  const rechargedReturn = directGroup.lines.find(
    (l) => "returned" in l && l.returned,
  );
  assert.ok(rechargedReturn && "issuer" in rechargedReturn);
  assert.equal(rechargedReturn.issuer, "Example Stock Issuer");

  const checkpointGroup = linesB.groups.find(
    (g) => g.work_order?.id === woRoute.id,
  );
  assert.ok(checkpointGroup && checkpointGroup.kind === "parts");
  assert.equal(checkpointGroup.amount, "12.00");

  // --- Labour visibility rule (L621) unchanged ---
  const supCard = await labour.cost(supervisor, fixture.woMain.id);
  assert.ok("parts" in supCard, JSON.stringify(supCard));
  assert.equal(supCard.excludes_labour, true);
  assert.equal(supCard.labour.amount, undefined);
  assert.deepEqual(supCard.parts, { amount: "24.00", lines: 2 });
  assert.equal(supCard.total, "24.00");

  const supAssetA = await labour.assetCost(
    supervisor,
    fixture.assetA.id,
    period,
  );
  assert.ok("parts" in supAssetA, JSON.stringify(supAssetA));
  assert.equal(supAssetA.excludes_labour, true);
  assert.equal(supAssetA.labour.amount, undefined);
  assert.equal(supAssetA.total, "34.01");

  const supLinesA = await labour.assetCostLines(
    supervisor,
    fixture.assetA.id,
    period,
    { scope: null, kind: null, cursor: null },
  );
  assert.ok("scopes" in supLinesA, JSON.stringify(supLinesA));
  assert.deepEqual(supLinesA.scopes, [
    { asset_id: fixture.assetA.id, total: "24.00" },
    { asset_id: fixture.assetChild.id, total: "10.01" },
  ]);
  assert.ok(supLinesA.groups.every((g) => g.kind !== "labour"));
});
