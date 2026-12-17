import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createRecord, type Site, updateRecord, withActor } from "@hum/db";
import { type AuditPage, parsePartDetail, parsePartsList } from "@hum/session";
import { createAuditService } from "../src/audit.ts";
import { dispatchEvents } from "../src/notifications.ts";
import type {
  OpeningBalanceBatchResult,
  OpeningBalanceListResult,
} from "../src/opening-balances.ts";
import type {
  PartSummary,
  StoreroomBinSummary,
  StoreroomSummary,
} from "../src/parts.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

describe("Opening stock balances without inventing costs (#1105)", () => {
  let h: SyncHarness;
  let siteA: Site;
  let siteB: Site;
  let storekeeperA: string;
  let storekeeperB: string;
  let companyManager: string;
  let plannerA: string;
  let techA: string;
  let viewerA: string;
  const tokens = new Map<string, string>();

  const as = async (person: string) => {
    let token = tokens.get(person);
    if (!token) {
      token = (await h.signIn(person)).token;
      tokens.set(person, token);
    }
    return token;
  };

  const get = async (path: string, person: string) =>
    h.app.request(`http://hum.test${path}`, {
      headers: h.bearer(await as(person)),
    });

  const send = async (
    method: string,
    path: string,
    person: string,
    body: unknown,
  ) =>
    h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(await as(person)),
        "content-type": "application/json",
        origin: "https://hum.example.test",
      },
      body: JSON.stringify(body),
    });

  before(async () => {
    h = await startSyncHarness();
    storekeeperA = await h.person("Example Storekeeper A");
    storekeeperB = await h.person("Example Storekeeper B");
    companyManager = await h.person("Example Company Manager");
    plannerA = await h.person("Example Planner A");
    techA = await h.person("Example Technician A");
    viewerA = await h.person("Example Viewer A");

    siteA = await h.createSite("North Mill", [storekeeperA], ["Storekeeper"]);
    siteB = await h.createSite("South Mill", [storekeeperB], ["Storekeeper"]);

    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "site", siteA.id, { currency: "USD" });
      await updateRecord(tx, "site", siteB.id, { currency: "EUR" });
      await createRecord(tx, "site_member", {
        site_id: siteA.id,
        person_id: plannerA,
        roles: ["Planner"],
      });
      await createRecord(tx, "site_member", {
        site_id: siteA.id,
        person_id: techA,
        roles: ["Technician"],
      });
      await createRecord(tx, "site_member", {
        site_id: siteA.id,
        person_id: viewerA,
        roles: ["Viewer"],
      });
      await updateRecord(tx, "person", companyManager, {
        company_role: "Manager",
      });
    });
  });

  after(async () => {
    await h.close();
  });

  it("posts mixed batch with withhold/explicit-zero/idempotent re-post, computes 2@5 + 3@10 -> value 40 / avg 8, keeps separate site books & currency, stays silent under Notifications 12, and enforces permissions & audit", async () => {
    // 1. Setup storerooms, bins and parts at Site A (USD) and Site B (EUR).
    const srARes = await send(
      "POST",
      `/api/sites/${siteA.id}/storerooms`,
      storekeeperA,
      { name: "Main Store A" },
    );
    assert.equal(srARes.status, 201);
    const { storeroom: srA } = (await srARes.json()) as {
      storeroom: StoreroomSummary;
    };

    const binA1Res = await send(
      "POST",
      `/api/sites/${siteA.id}/storerooms/${srA.id}/bins`,
      storekeeperA,
      { name: "A-01" },
    );
    const binA2Res = await send(
      "POST",
      `/api/sites/${siteA.id}/storerooms/${srA.id}/bins`,
      storekeeperA,
      { name: "A-02" },
    );
    assert.equal(binA1Res.status, 201);
    assert.equal(binA2Res.status, 201);
    const { bin: binA1 } = (await binA1Res.json()) as {
      bin: StoreroomBinSummary;
    };
    const { bin: binA2 } = (await binA2Res.json()) as {
      bin: StoreroomBinSummary;
    };

    const srBRes = await send(
      "POST",
      `/api/sites/${siteB.id}/storerooms`,
      storekeeperB,
      { name: "Main Store B" },
    );
    assert.equal(srBRes.status, 201);
    const { storeroom: srB } = (await srBRes.json()) as {
      storeroom: StoreroomSummary;
    };
    const binB1Res = await send(
      "POST",
      `/api/sites/${siteB.id}/storerooms/${srB.id}/bins`,
      storekeeperB,
      { name: "B-01" },
    );
    assert.equal(binB1Res.status, 201);
    const { bin: binB1 } = (await binB1Res.json()) as {
      bin: StoreroomBinSummary;
    };

    // Shared part (usable at both Site A and Site B) + local part at Site A.
    const sharedRes = await send(
      "POST",
      `/api/sites/${siteA.id}/parts`,
      companyManager,
      {
        scope: "shared",
        name: "Deep Groove Bearing 6204",
        stock_unit: "each",
      },
    );
    assert.equal(sharedRes.status, 201);
    const { part: bearing } = (await sharedRes.json()) as {
      part: PartSummary;
    };

    const freePartRes = await send(
      "POST",
      `/api/sites/${siteA.id}/parts`,
      storekeeperA,
      {
        scope: "local",
        name: "Reclaimed O-Ring Kit",
        stock_unit: "kit",
      },
    );
    assert.equal(freePartRes.status, 201);
    const { part: oRing } = (await freePartRes.json()) as {
      part: PartSummary;
    };

    // 2. Permission denials & site scoping.
    for (const deniedPerson of [viewerA, techA, plannerA]) {
      const denied = await send(
        "POST",
        `/api/sites/${siteA.id}/parts/opening-balances`,
        deniedPerson,
        {
          rows: [
            {
              source_ref: "DENIED-1",
              part_id: bearing.id,
              bin_id: binA1.id,
              quantity: 1,
              unit_cost: 5,
            },
          ],
        },
      );
      assert.equal(denied.status, 403);
    }

    // Storekeeper A cannot access or post to Site B.
    const crossSitePost = await send(
      "POST",
      `/api/sites/${siteB.id}/parts/opening-balances`,
      storekeeperA,
      {
        rows: [
          {
            source_ref: "CROSS-1",
            part_id: bearing.id,
            bin_id: binB1.id,
            quantity: 1,
            unit_cost: 5,
          },
        ],
      },
    );
    assert.equal(crossSitePost.status, 404);
    const crossSiteList = await get(
      `/api/sites/${siteB.id}/parts/opening-balances`,
      storekeeperA,
    );
    assert.equal(crossSiteList.status, 404);

    // 3. Mixed batch at Site A:
    //    - 2 @ 5 in bin A1 (valid)
    //    - 3 @ 10 in bin A2 (valid) => site value 40, average 8
    //    - 4 @ 0 in bin A1 for O-Ring (explicit zero -> valid)
    //    - 20 with missing cost (null) -> withheld, never invented
    //    - 7 with blank cost ("   ") -> withheld, never invented
    //    - 3 with negative cost (-2) -> withheld
    const eventsBefore = await h.pool.query<{ count: string }>(
      "SELECT count(*)::text FROM hum_event WHERE kind = 'part_opening_balance_posted'",
    );
    const notifsBefore = await h.pool.query<{ count: string }>(
      "SELECT count(*)::text FROM notification",
    );

    const postMixedBatch = () =>
      send(
        "POST",
        `/api/sites/${siteA.id}/parts/opening-balances`,
        storekeeperA,
        {
          rows: [
            {
              source_ref: "IMP-001",
              part_id: bearing.id,
              bin_id: binA1.id,
              quantity: 2,
              unit_cost: 5,
            },
            {
              source_ref: "IMP-002",
              part_id: bearing.id,
              bin_id: binA2.id,
              quantity: 3,
              unit_cost: 10,
            },
            {
              source_ref: "IMP-003",
              part_id: oRing.id,
              bin_id: binA1.id,
              quantity: 4,
              unit_cost: 0,
            },
            {
              source_ref: "IMP-004",
              part_id: bearing.id,
              bin_id: binA1.id,
              quantity: 20,
              unit_cost: null,
            },
            {
              source_ref: "IMP-005",
              part_id: bearing.id,
              bin_id: binA2.id,
              quantity: 7,
              unit_cost: "   ",
            },
            {
              source_ref: "IMP-006",
              part_id: bearing.id,
              bin_id: binA1.id,
              quantity: 3,
              unit_cost: -2,
            },
          ],
        },
      );
    const concurrentResponses = await Promise.all([
      postMixedBatch(),
      postMixedBatch(),
    ]);
    const batches = await Promise.all(
      concurrentResponses.map(async (res) => {
        assert.equal(res.status, 200);
        return (await res.json()) as OpeningBalanceBatchResult;
      }),
    );
    const batch1 = batches.find(
      (batch) => batch.reconciliation.posted_count === 3,
    );
    const retry = batches.find(
      (batch) => batch.reconciliation.skipped_count === 3,
    );
    assert.ok(batch1);
    assert.ok(retry);
    assert.equal(retry.reconciliation.posted_count, 0);
    assert.equal(retry.reconciliation.withheld_count, 3);

    assert.equal(batch1.site_id, siteA.id);
    assert.equal(batch1.currency, "USD");
    assert.equal(batch1.source, "import");
    assert.deepEqual(batch1.reconciliation, {
      source_rows: 6,
      posted_count: 3,
      skipped_count: 0,
      withheld_count: 3,
      reconciled: true,
      posted_quantity: 9,
      posted_value: 40,
      skipped_quantity: 0,
      skipped_value: 0,
      withheld_quantity: 30,
    });
    assert.equal(batch1.rows[0]?.status, "posted");
    assert.equal(batch1.rows[0]?.total_value, 10);
    assert.equal(batch1.rows[1]?.status, "posted");
    assert.equal(batch1.rows[1]?.total_value, 30);
    assert.equal(batch1.rows[2]?.status, "posted");
    assert.equal(batch1.rows[2]?.unit_cost, 0);
    assert.equal(batch1.rows[2]?.total_value, 0);
    assert.equal(batch1.rows[3]?.status, "withheld");
    assert.equal(batch1.rows[3]?.reason, "missing_cost");
    assert.equal(batch1.rows[4]?.status, "withheld");
    assert.equal(batch1.rows[4]?.reason, "missing_cost");
    assert.equal(batch1.rows[5]?.status, "withheld");
    assert.equal(batch1.rows[5]?.reason, "invalid_cost");

    // 4. Notifications 12: imported entries raise ZERO hum_event rows and ZERO notifications.
    await dispatchEvents(h.pool);
    const eventsAfterImport = await h.pool.query<{ count: string }>(
      "SELECT count(*)::text FROM hum_event WHERE kind = 'part_opening_balance_posted'",
    );
    const notifsAfterImport = await h.pool.query<{ count: string }>(
      "SELECT count(*)::text FROM notification",
    );
    assert.equal(eventsAfterImport.rows[0]?.count, eventsBefore.rows[0]?.count);
    assert.equal(notifsAfterImport.rows[0]?.count, notifsBefore.rows[0]?.count);

    // 5. Immediate visibility in existing part/bin queries (parsed via @hum/session).
    const partsListRes = await get(`/api/sites/${siteA.id}/parts`, viewerA);
    assert.equal(partsListRes.status, 200);
    const parsedList = parsePartsList(await partsListRes.json());
    const bearingView = parsedList.parts.find((p) => p.id === bearing.id);
    assert.ok(bearingView);
    assert.deepEqual(bearingView.totals, {
      on_hand: 5,
      reserved: 0,
      available: 5,
      on_order: 0,
    });
    assert.deepEqual(bearingView.valuation, {
      currency: "USD",
      stock_value: 40,
      average_cost: 8,
      opening_value: 40,
      has_cost_basis: true,
    });

    const detailRes = await get(
      `/api/sites/${siteA.id}/parts/${bearing.id}`,
      viewerA,
    );
    assert.equal(detailRes.status, 200);
    const { part: bearingDetail } = parsePartDetail(await detailRes.json());
    const bins = bearingDetail.storerooms.flatMap((s) => s.bins);
    assert.equal(bins.length, 2);
    const viewA1 = bins.find((b) => b.bin_id === binA1.id);
    const viewA2 = bins.find((b) => b.bin_id === binA2.id);
    assert.ok(viewA1 && viewA2);
    assert.equal(viewA1.on_hand, 2);
    assert.equal(viewA1.opening_quantity, 2);
    assert.equal(viewA1.opening_value, 10);
    assert.equal(viewA2.on_hand, 3);
    assert.equal(viewA2.opening_quantity, 3);
    assert.equal(viewA2.opening_value, 30);

    const oRingView = parsedList.parts.find((p) => p.id === oRing.id);
    assert.ok(oRingView);
    assert.equal(oRingView.totals.on_hand, 4);
    assert.deepEqual(oRingView.valuation, {
      currency: "USD",
      stock_value: 0,
      average_cost: 0,
      opening_value: 0,
      has_cost_basis: true,
    });

    // 6. Idempotent re-post of the same batch + fixing one withheld row:
    //    previously posted rows are skipped (never duplicated); newly fixed row posts once.
    const batch2Res = await send(
      "POST",
      `/api/sites/${siteA.id}/parts/opening-balances`,
      storekeeperA,
      {
        rows: [
          {
            source_ref: "IMP-001",
            part_id: bearing.id,
            bin_id: binA1.id,
            quantity: 2,
            unit_cost: 5,
          },
          {
            source_ref: "IMP-002",
            part_id: bearing.id,
            bin_id: binA2.id,
            quantity: 3,
            unit_cost: 10,
          },
          {
            source_ref: "IMP-003",
            part_id: oRing.id,
            bin_id: binA1.id,
            quantity: 4,
            unit_cost: 0,
          },
          {
            source_ref: "IMP-004",
            part_id: oRing.id,
            bin_id: binA2.id,
            quantity: 6,
            unit_cost: 2.5,
          },
        ],
      },
    );
    assert.equal(batch2Res.status, 200);
    const batch2 = (await batch2Res.json()) as OpeningBalanceBatchResult;
    assert.deepEqual(batch2.reconciliation, {
      source_rows: 4,
      posted_count: 1,
      skipped_count: 3,
      withheld_count: 0,
      reconciled: true,
      posted_quantity: 6,
      posted_value: 15,
      skipped_quantity: 9,
      skipped_value: 40,
      withheld_quantity: 0,
    });
    assert.equal(batch2.rows[0]?.status, "skipped");
    assert.equal(batch2.rows[0]?.reason, "already_posted");
    assert.equal(batch2.rows[1]?.status, "skipped");
    assert.equal(batch2.rows[2]?.status, "skipped");
    assert.equal(batch2.rows[3]?.status, "posted");

    // Bearing at Site A is completely untouched by the idempotent re-post.
    const bearingAfterRepost = parsePartDetail(
      await (
        await get(`/api/sites/${siteA.id}/parts/${bearing.id}`, viewerA)
      ).json(),
    ).part;
    assert.equal(bearingAfterRepost.totals.on_hand, 5);
    assert.equal(bearingAfterRepost.valuation?.stock_value, 40);
    assert.equal(bearingAfterRepost.valuation?.average_cost, 8);

    // 7. Separate books and currency at Site B (EUR) for the same shared part.
    const batchBRes = await send(
      "POST",
      `/api/sites/${siteB.id}/parts/opening-balances`,
      storekeeperB,
      {
        source: "person",
        rows: [
          {
            source_ref: "IMP-001", // Same source_ref at another site is independent!
            part_id: bearing.id,
            bin_id: binB1.id,
            quantity: 4,
            unit_cost: 12,
            note: "Initial EUR stock count",
          },
        ],
      },
    );
    assert.equal(batchBRes.status, 200);
    const batchB = (await batchBRes.json()) as OpeningBalanceBatchResult;
    assert.equal(batchB.currency, "EUR");
    assert.equal(batchB.reconciliation.posted_count, 1);
    assert.equal(batchB.reconciliation.posted_value, 48);

    // Direct person post registers hum_event with no cost in payload, and still sends zero notifications.
    await dispatchEvents(h.pool);
    const personEventRes = await h.pool.query<{
      kind: string;
      payload: Record<string, unknown>;
    }>(
      `SELECT kind, payload FROM hum_event
       WHERE site_id = $1::uuid AND kind = 'part_opening_balance_posted'`,
      [siteB.id],
    );
    assert.equal(personEventRes.rows.length, 1);
    assert.equal(personEventRes.rows[0]?.payload.unit_cost, undefined);
    assert.equal(personEventRes.rows[0]?.payload.total_value, undefined);
    const notifsAfterPerson = await h.pool.query<{ count: string }>(
      "SELECT count(*)::text FROM notification",
    );
    assert.equal(notifsAfterPerson.rows[0]?.count, notifsBefore.rows[0]?.count);

    // Verify GET opening-balances on both sites shows separate books & currencies.
    const listARes = await get(
      `/api/sites/${siteA.id}/parts/opening-balances?part_id=${bearing.id}`,
      viewerA,
    );
    assert.equal(listARes.status, 200);
    const listA = (await listARes.json()) as OpeningBalanceListResult;
    assert.equal(listA.currency, "USD");
    assert.equal(listA.site_summary.total_opening_quantity, 5);
    assert.equal(listA.site_summary.total_opening_value, 40);
    assert.equal(listA.parts[0]?.average_cost, 8);
    assert.equal(listA.parts[0]?.bins.length, 2);

    const listBRes = await get(
      `/api/sites/${siteB.id}/parts/opening-balances?part_id=${bearing.id}`,
      storekeeperB,
    );
    assert.equal(listBRes.status, 200);
    const listB = (await listBRes.json()) as OpeningBalanceListResult;
    assert.equal(listB.currency, "EUR");
    assert.equal(listB.site_summary.total_opening_quantity, 4);
    assert.equal(listB.site_summary.total_opening_value, 48);
    assert.equal(listB.parts[0]?.average_cost, 12);

    // 8. Audit trail records opening balances under Parts / Opening balances with Import source.
    const audit = createAuditService({ pool: h.pool });
    const partAudit = await audit.page(viewerA, siteA.id, {
      table: "part",
      record: bearing.id,
    });
    assert.ok(!("error" in partAudit));
    const entries = (partAudit as AuditPage).entries;
    const obEntries = entries.filter(
      (e) =>
        e.table === "part_opening_balance" &&
        e.activityKind === "Opening balances",
    );
    assert.equal(obEntries.length, 2);
    assert.ok(obEntries.every((e) => e.source === "Import"));
    const costEntries = entries.filter(
      (e) =>
        e.table === "part_site_cost" && e.activityKind === "Opening balances",
    );
    assert.ok(costEntries.length >= 1);

    // 9. Database trigger enforces immutability on posted opening balance entries.
    const firstEntryId = batch1.rows[0]?.entry_id;
    assert.ok(firstEntryId);
    await assert.rejects(
      () =>
        withActor(h.pool, storekeeperA, async (tx) => {
          await updateRecord(tx, "part_opening_balance", firstEntryId, {
            unit_cost: 99,
          });
        }),
      /opening_balance_fixed/,
    );

    const precisionRes = await send(
      "POST",
      `/api/sites/${siteA.id}/parts/opening-balances`,
      storekeeperA,
      {
        rows: [
          {
            source_ref: "IMP-DECIMAL",
            part_id: bearing.id,
            bin_id: binA1.id,
            quantity: 0.015,
            unit_cost: 0.01,
          },
          {
            source_ref: "IMP-OVERFLOW",
            part_id: bearing.id,
            bin_id: binA1.id,
            quantity: 1000,
            unit_cost: 1000000000,
          },
        ],
      },
    );
    assert.equal(precisionRes.status, 200);
    const precision = (await precisionRes.json()) as OpeningBalanceBatchResult;
    assert.equal(precision.rows[0]?.total_value, 0.0002);
    assert.equal(precision.rows[1]?.reason, "balance_out_of_range");
    assert.equal(precision.reconciliation.posted_count, 1);
  });
});
