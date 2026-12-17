import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AuditPage,
  isReady,
  type WorkOrderDetail,
  workOrderOf,
} from "@hum/session";
import type { Change, PullResponse, PushResponse } from "@hum/sync";
import { dispatchEvents } from "../src/notifications.ts";
import {
  lockPartReservations,
  type PartKitResult,
  reconcilePartBinReservations,
  refreshPartReadiness,
} from "../src/part-reservation-store.ts";
import type { PartSummary } from "../src/parts.ts";
import { readyToSchedule, startSyncHarness } from "./sync-harness.ts";

interface SiteKittingView {
  allow_reserved_as_kitted: boolean;
  has_storekeeper: boolean;
}

interface PickListView {
  policy: SiteKittingView;
  items: Array<{
    work_order_id: string;
    staging_spot: string | null;
    kit_marked_ready: boolean;
    readiness: WorkOrderDetail["work_order"]["readiness"];
    reservations: PartKitResult["reservations"];
    picks: PartKitResult["picks"];
  }>;
}

test("storekeeper stages kits, protects picked stock, blocks bypass, handles stock loss, staffing, sync and audit (#1107)", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());

  const planner = await h.person("Example Kit Planner");
  const storekeeper = await h.person("Example Kit Storekeeper");
  const supervisor = await h.person("Example Kit Supervisor");
  const technician = await h.person("Example Kit Technician");
  const outsider = await h.person("Example Kit Outsider");

  const site = await h.createSite(
    "Example Kitting Plant",
    [planner],
    ["Planner"],
  );
  const otherSite = await h.createSite(
    "Example Remote Plant",
    [outsider],
    ["Storekeeper", "Planner"],
  );

  const {
    placementA,
    placementB,
    partA,
    partB,
    binA,
    binB,
    location,
    otherLocation,
  } = await withActor(h.pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: storekeeper,
      roles: ["Storekeeper"],
    });
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: supervisor,
      roles: ["Supervisor"],
    });
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: technician,
      roles: ["Technician"],
    });
    const store = await createRecord(tx, "storeroom", {
      site_id: site.id,
      name: "Example Central Store",
    });
    const binA = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: store.id,
      name: "K01",
    });
    const binB = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: store.id,
      name: "K02",
    });
    const partA = await createRecord(tx, "part", {
      site_id: site.id,
      organisation_id: site.organisation_id,
      name: "Example Cartridge Seal",
      code: "SEAL-1107",
      stock_unit: "each",
    });
    const partB = await createRecord(tx, "part", {
      site_id: site.id,
      organisation_id: site.organisation_id,
      name: "Example Flange Gasket",
      code: "GASK-1107",
      stock_unit: "each",
    });
    const placementA = await createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: store.id,
      bin_id: binA.id,
      part_id: partA.id,
      on_order: 5,
    });
    const placementB = await createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: store.id,
      bin_id: binB.id,
      part_id: partB.id,
      on_order: 2,
    });
    const location = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Example Line 4",
    });
    const otherLocation = await createRecord(tx, "location", {
      site_id: otherSite.id,
      name: "Example Remote Line",
    });
    return {
      placementA,
      placementB,
      partA,
      partB,
      binA,
      binB,
      location,
      otherLocation,
    };
  });

  const tokens = new Map<string, string>();
  for (const person of [
    planner,
    storekeeper,
    supervisor,
    technician,
    outsider,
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
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await response.json()) as T;
    assert.equal(
      response.status,
      status,
      `${method} ${path}: ${JSON.stringify(json)}`,
    );
    return json;
  }

  async function job(
    title: string,
    person = planner,
    siteId = site.id,
    place = location.id,
  ) {
    const created = await api<WorkOrderDetail>(
      person,
      "POST",
      `/api/sites/${siteId}/work-orders`,
      {
        asset_id: null,
        location_id: place,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      },
      201,
    );
    return created.work_order.id;
  }

  async function receipt(
    partId: string,
    binId: string,
    quantity: number,
    sourceRef: string,
  ) {
    return api(
      h.admin,
      "POST",
      `/api/sites/${site.id}/parts/opening-balances`,
      {
        source: "person",
        rows: [
          {
            source_ref: sourceRef,
            part_id: partId,
            bin_id: binId,
            quantity,
            unit_cost: 4,
          },
        ],
      },
    );
  }

  const view = (id: string, who = planner) =>
    api<WorkOrderDetail>(who, "GET", `/api/work-orders/${id}`);
  const readKit = (id: string, who = storekeeper) =>
    api<PartKitResult>(who, "GET", `/api/work-orders/${id}/part-kit`);
  const pickPath = (id: string) => `/api/work-orders/${id}/part-kit/picks`;
  const readyPath = (id: string) => `/api/work-orders/${id}/part-kit/ready`;
  const reservePath = (id: string) =>
    `/api/work-orders/${id}/part-reservations`;

  await receipt(partA.id, binA.id, 9, "seed-a");
  await receipt(partB.id, binB.id, 4, "seed-b");

  const jobOld = await job("Rebuild primary pump");
  const jobMid = await job("Rebuild backup pump");
  const jobKit = await job("Rebuild booster pump");
  const jobRemote = await job(
    "Remote pump work",
    outsider,
    otherSite.id,
    otherLocation.id,
  );

  for (const id of [jobOld, jobMid, jobKit]) {
    await api(planner, "PUT", `/api/work-orders/${id}/readiness/parts_kitted`, {
      applies: true,
    });
  }
  const empty = await api<WorkOrderDetail>(
    planner,
    "POST",
    `/api/work-orders/${jobKit}/readiness/parts_kitted/mark`,
    { met: true },
  );
  assert.equal(
    empty.work_order.readiness.find((c) => c.check === "parts_kitted")?.met,
    false,
  );
  // Independent other checks on jobMid and jobKit
  for (const id of [jobMid, jobKit]) {
    await api(
      planner,
      "PUT",
      `/api/work-orders/${id}/readiness/machine_available`,
      { applies: true },
    );
    await api(
      planner,
      "PUT",
      `/api/work-orders/${id}/readiness/permit_or_lockout`,
      { applies: true },
    );
    await api(
      planner,
      "POST",
      `/api/work-orders/${id}/readiness/machine_available/mark`,
      { met: true },
    );
  }

  // Assign technician to jobMid and jobKit so we can verify work_parts_short scoping
  for (const id of [jobMid, jobKit]) {
    await api(planner, "PATCH", `/api/work-orders/${id}`, {
      lead_id: technician,
    });
    await h.pool.query(
      "UPDATE hum_event SET created_at = created_at - interval '5 minutes' WHERE kind = 'work_assigned' AND record_id = $1",
      [id],
    );
  }

  const resOld = randomUUID();
  const resMid = randomUUID();
  const resKitA = randomUUID();
  const resKitB = randomUUID();

  await api(planner, "POST", reservePath(jobOld), {
    kind: "reserve_part",
    reservation_id: resOld,
    part_bin_id: placementA.id,
    quantity: 3,
  });
  await api(planner, "POST", reservePath(jobMid), {
    kind: "reserve_part",
    reservation_id: resMid,
    part_bin_id: placementA.id,
    quantity: 3,
  });
  await api(planner, "POST", reservePath(jobKit), {
    kind: "reserve_part",
    reservation_id: resKitA,
    part_bin_id: placementA.id,
    quantity: 3,
  });
  await api(planner, "POST", reservePath(jobKit), {
    kind: "reserve_part",
    reservation_id: resKitB,
    part_bin_id: placementB.id,
    quantity: 2,
  });

  await t.test(
    "site policy readback, pick list, role enforcement and no manual bypass on staffed site",
    async () => {
      const kitting = await api<SiteKittingView>(
        storekeeper,
        "GET",
        `/api/sites/${site.id}/part-kitting`,
      );
      assert.deepEqual(kitting, {
        allow_reserved_as_kitted: false,
        has_storekeeper: true,
      });

      // Even if Admin enables allow_reserved_as_kitted while a Storekeeper exists,
      // full shelf reservation does NOT meet parts_kitted on a staffed site.
      const updated = await api<SiteKittingView>(
        h.admin,
        "PUT",
        `/api/sites/${site.id}/part-kitting`,
        { allow_reserved_as_kitted: true },
      );
      assert.deepEqual(updated, {
        allow_reserved_as_kitted: true,
        has_storekeeper: true,
      });
      assert.equal((await view(jobKit)).work_order.readiness[0]?.met, false);

      // Pick list shows all three open jobs in queue order; outsider gets 404.
      const list = await api<PickListView>(
        storekeeper,
        "GET",
        `/api/sites/${site.id}/pick-list`,
      );
      assert.deepEqual(
        list.items.map((item) => item.work_order_id),
        [jobOld, jobMid, jobKit],
      );
      await api(
        outsider,
        "GET",
        `/api/sites/${site.id}/pick-list`,
        undefined,
        404,
      );
      await api(
        outsider,
        "GET",
        `/api/work-orders/${jobKit}/part-kit`,
        undefined,
        404,
      );

      // Non-Storekeepers cannot pick or mark kit ready.
      const forbiddenPick = {
        pick_id: randomUUID(),
        reservation_id: resKitA,
        quantity: 1,
        staging_spot: "Bay 1",
      };
      for (const actor of [planner, supervisor, technician, h.admin]) {
        await api(actor, "POST", pickPath(jobKit), forbiddenPick, 403);
        await api(actor, "POST", readyPath(jobKit), {}, 403);
      }
      await api(outsider, "POST", pickPath(jobKit), forbiddenPick, 404);
      await api(outsider, "POST", readyPath(jobKit), {}, 404);

      // Blank staging spot or invalid quantity precision rejected as 400.
      await api(
        storekeeper,
        "POST",
        pickPath(jobKit),
        { ...forbiddenPick, staging_spot: "   " },
        400,
      );
      await api(
        storekeeper,
        "POST",
        pickPath(jobKit),
        { ...forbiddenPick, quantity: 0.0009 },
        400,
      );

      // Cannot mark kit ready before all reserved units are staged.
      assert.deepEqual(
        await api(storekeeper, "POST", readyPath(jobKit), {}, 409),
        { error: "part_kit_incomplete" },
      );

      for (const actor of [planner, supervisor, storekeeper]) {
        const marked = await api<WorkOrderDetail>(
          actor,
          "POST",
          `/api/work-orders/${jobKit}/readiness/parts_kitted/mark`,
          { met: true },
        );
        assert.equal(
          marked.work_order.readiness.find((c) => c.check === "parts_kitted")
            ?.met,
          false,
        );
      }
      const bypassChange: Change = {
        change_id: randomUUID(),
        table: "work_order",
        record_id: jobKit,
        site_id: site.id,
        op: "command",
        fields: { kind: "readiness_mark", check: "parts_kitted", met: true },
        base: {},
        made_at: new Date().toISOString(),
        made_offline: true,
      };
      const pushedBypass = await api<PushResponse>(
        storekeeper,
        "POST",
        "/api/sync/push",
        { changes: [bypassChange] },
      );
      assert.equal(pushedBypass.receipts[0]?.outcome, "applied");
      assert.equal(
        (await view(jobKit)).work_order.readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        false,
      );

      // Direct sync update to kit columns is refused.
      const directUpdate = await api<PushResponse>(
        planner,
        "POST",
        "/api/sync/push",
        {
          changes: [
            {
              change_id: randomUUID(),
              table: "work_order",
              record_id: jobKit,
              site_id: site.id,
              op: "update",
              fields: { parts_kit_marked_ready: true },
              base: {},
              made_at: new Date().toISOString(),
              made_offline: false,
            },
          ],
        },
      );
      assert.equal(directUpdate.receipts[0]?.outcome, "refused");

      // Empty kit (job with no reservations) cannot be marked ready.
      const emptyJob = await job("No parts job");
      assert.deepEqual(
        await api(
          storekeeper,
          "POST",
          readyPath(emptyJob),
          { staging_spot: "Bay 9" },
          409,
        ),
        { error: "part_kit_incomplete" },
      );
    },
  );

  await t.test(
    "staging reserved units to a named spot preserves exclusive stock, invalidates stale moves, prevents double-pick, and completes on kit ready",
    async () => {
      // Preview a Planner move from jobKit -> jobOld before Storekeeper picks.
      const moveCmd = {
        kind: "move_part_reservation" as const,
        reservation_id: randomUUID(),
        source_id: resKitA,
        destination_work_order_id: jobOld,
        quantity: 1,
      };
      const stalePreview = await api<{ review_token: string }>(
        planner,
        "POST",
        `${reservePath(jobKit)}/preview`,
        moveCmd,
      );

      // Storekeeper stages fractional 0.5 then 2.5 units of resKitA to "Bay 2, Rack A".
      const pick1Id = randomUUID();
      const afterPick1 = await api<PartKitResult>(
        storekeeper,
        "POST",
        pickPath(jobKit),
        {
          pick_id: pick1Id,
          reservation_id: resKitA,
          quantity: 0.5,
          staging_spot: "  Bay 2, Rack A  ",
        },
      );
      assert.equal(afterPick1.staging_spot, "Bay 2, Rack A");
      assert.equal(afterPick1.kit_marked_ready, false);
      assert.deepEqual(afterPick1.bin, {
        id: placementA.id,
        on_hand: 8.5,
        reserved: 8.5,
        available: 0,
        on_order: 5,
      });
      assert.equal(
        afterPick1.reservations.find((r) => r.id === resKitA)?.picked,
        0.5,
      );
      assert.equal(
        afterPick1.reservations.find((r) => r.id === resKitA)?.reserved,
        2.5,
      );

      const retryPick1 = await api<PartKitResult>(
        storekeeper,
        "POST",
        pickPath(jobKit),
        {
          pick_id: pick1Id,
          reservation_id: resKitA,
          quantity: 0.5,
          staging_spot: "Bay 2, Rack A",
        },
      );
      assert.equal(retryPick1.bin?.on_hand, 8.5);
      assert.equal(retryPick1.picks.length, 1);

      // Reusing pick_id with a different quantity or spot fails with 409 id_taken.
      assert.deepEqual(
        await api(
          storekeeper,
          "POST",
          pickPath(jobKit),
          {
            pick_id: pick1Id,
            reservation_id: resKitA,
            quantity: 1,
            staging_spot: "Bay 2, Rack A",
          },
          409,
        ),
        { error: "id_taken" },
      );

      assert.deepEqual(
        await api(
          planner,
          "POST",
          reservePath(jobKit),
          { ...moveCmd, review_token: stalePreview.review_token },
          409,
        ),
        { error: "part_reservation_review_required" },
      );

      // Another work order cannot pick jobKit's reservation line.
      await api(
        storekeeper,
        "POST",
        pickPath(jobMid),
        {
          pick_id: randomUUID(),
          reservation_id: resKitA,
          quantity: 1,
          staging_spot: "Bay 3",
        },
        404,
      );

      const gate = await h.pool.connect();
      let raceA: ReturnType<typeof h.app.request> | undefined;
      let raceB: ReturnType<typeof h.app.request> | undefined;
      try {
        await gate.query("BEGIN");
        await lockPartReservations({ client: gate, actor: h.admin }, site.id);
        const waitFor = async (count: number) => {
          for (let i = 0; i < 200; i++) {
            const { rows } = await gate.query<{ n: number }>(
              `SELECT count(*)::int AS n FROM pg_locks waiting JOIN pg_locks own
               USING (locktype, classid, objid, objsubid)
               WHERE own.pid = pg_backend_pid() AND own.granted
                 AND waiting.locktype = 'advisory' AND NOT waiting.granted`,
            );
            if ((rows[0]?.n ?? 0) >= count) return;
            await setTimeout(10);
          }
          assert.fail("concurrent picks did not wait on shared lock");
        };
        const headers = {
          ...h.bearer(tokens.get(storekeeper) ?? ""),
          "content-type": "application/json",
        };
        raceA = h.app.request(pickPath(jobKit), {
          method: "POST",
          headers,
          body: JSON.stringify({
            pick_id: randomUUID(),
            reservation_id: resKitA,
            quantity: 2.5,
            staging_spot: "Bay 2, Rack A",
          }),
        });
        await waitFor(1);
        raceB = h.app.request(pickPath(jobKit), {
          method: "POST",
          headers,
          body: JSON.stringify({
            pick_id: randomUUID(),
            reservation_id: resKitA,
            quantity: 2.5,
            staging_spot: "Bay 2, Rack A",
          }),
        });
        await waitFor(2);
      } finally {
        await gate.query("ROLLBACK");
        gate.release();
      }
      assert.ok(raceA && raceB);
      const [resA, resB] = await Promise.all([raceA, raceB]);
      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409]);

      assert.deepEqual(
        await api(
          storekeeper,
          "POST",
          pickPath(jobKit),
          {
            pick_id: randomUUID(),
            reservation_id: resKitA,
            quantity: 0.5,
            staging_spot: "Bay 2, Rack A",
          },
          409,
        ),
        { error: "part_reservation_unpicked_quantity" },
      );
      assert.deepEqual(
        await api(
          planner,
          "POST",
          `${reservePath(jobKit)}/preview`,
          { ...moveCmd, quantity: 1 },
          409,
        ),
        { error: "part_reservation_unpicked_quantity" },
      );

      assert.deepEqual(
        await api(storekeeper, "POST", readyPath(jobKit), {}, 409),
        { error: "part_kit_incomplete" },
      );

      const pickBId = randomUUID();
      const pickBChange: Change = {
        change_id: randomUUID(),
        table: "work_order",
        record_id: jobKit,
        site_id: site.id,
        op: "command",
        fields: {
          kind: "pick_part_reservation",
          pick_id: pickBId,
          reservation_id: resKitB,
          quantity: 2,
          staging_spot: "Bay 3",
        },
        base: {},
        made_at: new Date().toISOString(),
        made_offline: true,
      };
      const pushes = await Promise.all(
        [pickBChange, pickBChange].map((sent) =>
          api<PushResponse>(storekeeper, "POST", "/api/sync/push", {
            changes: [sent],
          }),
        ),
      );
      assert.ok(pushes.every((p) => p.receipts[0]?.outcome === "applied"));
      assert.equal(
        pushes.filter((p) => p.receipts[0]?.replayed === true).length,
        1,
      );
      const tampered = await api<PushResponse>(
        storekeeper,
        "POST",
        "/api/sync/push",
        {
          changes: [
            {
              ...pickBChange,
              fields: { ...pickBChange.fields, quantity: 1 },
            },
          ],
        },
      );
      assert.equal(tampered.receipts[0]?.outcome, "refused");
      assert.equal(tampered.receipts[0]?.reason, "change_id_taken");

      // Non-Storekeeper pushing kit command via sync is refused.
      const forbiddenSync = await api<PushResponse>(
        planner,
        "POST",
        "/api/sync/push",
        {
          changes: [
            {
              change_id: randomUUID(),
              table: "work_order",
              record_id: jobKit,
              site_id: site.id,
              op: "command",
              fields: { kind: "mark_part_kit_ready" },
              base: {},
              made_at: new Date().toISOString(),
              made_offline: false,
            },
          ],
        },
      );
      assert.equal(forbiddenSync.receipts[0]?.outcome, "refused");
      assert.equal(forbiddenSync.receipts[0]?.reason, "not_allowed");

      assert.equal(
        (await view(jobKit)).work_order.readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        false,
      );
      // Even manual mark by Storekeeper cannot bypass mark_part_kit_ready.
      const stillBlocked = await api<WorkOrderDetail>(
        storekeeper,
        "POST",
        `/api/work-orders/${jobKit}/readiness/parts_kitted/mark`,
        { met: true },
      );
      assert.equal(
        stillBlocked.work_order.readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        false,
      );

      assert.deepEqual(
        await api(storekeeper, "POST", readyPath(jobKit), {}, 409),
        { error: "part_kit_staging_spot_required" },
      );
      assert.equal((await readKit(jobKit)).kit_marked_ready, false);

      // Non-stock pending also blocks mark_part_kit_ready.
      await withActor(h.pool, h.admin, async (tx) => {
        await lockPartReservations(tx, site.id);
        await updateRecord(tx, "work_order", jobKit, {
          parts_non_stock_pending: true,
        });
        await refreshPartReadiness(tx, site.id, [jobKit]);
      });
      assert.deepEqual(
        await api(storekeeper, "POST", readyPath(jobKit), {}, 409),
        { error: "part_kit_incomplete" },
      );
      await withActor(h.pool, h.admin, async (tx) => {
        await lockPartReservations(tx, site.id);
        await updateRecord(tx, "work_order", jobKit, {
          parts_non_stock_pending: false,
        });
        await refreshPartReadiness(tx, site.id, [jobKit]);
      });

      // Storekeeper marks kit ready (consolidating onto "Staging Bench 4").
      const readyRes = await api<PartKitResult>(
        storekeeper,
        "POST",
        readyPath(jobKit),
        { staging_spot: "Staging Bench 4" },
      );
      assert.equal(readyRes.kit_marked_ready, true);
      assert.equal(readyRes.staging_spot, "Staging Bench 4");
      assert.equal(readyRes.kit_ready_by, storekeeper);
      assert.ok(readyRes.kit_ready_at);
      assert.equal(
        readyRes.readiness.find((c) => c.check === "parts_kitted")?.met,
        true,
      );
      // Other checks stay untouched (machine_available=true, permit_or_lockout=false).
      assert.equal(
        readyRes.readiness.find((c) => c.check === "machine_available")?.met,
        true,
      );
      assert.equal(
        readyRes.readiness.find((c) => c.check === "permit_or_lockout")?.met,
        false,
      );
      assert.equal(isReady(readyRes.readiness), false);

      // Idempotent repeat of mark_part_kit_ready returns the same ready timestamp.
      const readyAgain = await api<PartKitResult>(
        storekeeper,
        "POST",
        readyPath(jobKit),
        {},
      );
      assert.equal(readyAgain.kit_ready_at, readyRes.kit_ready_at);

      // Work order detail readback exposes parts_kit and updated readiness.
      const detail = await view(jobKit);
      assert.deepEqual(detail.work_order.parts_kit, {
        staging_spot: "Staging Bench 4",
        marked_ready: true,
        ready_at: readyRes.kit_ready_at,
        ready_by: storekeeper,
      });

      // Catalogue totals reflect shelf reduction (9 - 3 = 6 on hand, 6 reserved, 0 available).
      const { part: partSummary } = await api<{ part: PartSummary }>(
        planner,
        "GET",
        `/api/sites/${site.id}/parts/${partA.id}`,
      );
      assert.deepEqual(partSummary.totals, {
        on_hand: 6,
        reserved: 6,
        available: 0,
        on_order: 5,
      });

      // DB invariants reject decreasing picked or mutating a pick row.
      await assert.rejects(
        () =>
          withActor(h.pool, h.admin, (tx) =>
            updateRecord(tx, "work_order_part_reservation", resKitA, {
              picked: 2,
              reserved: 1,
            }),
          ),
        /part_reservation_picked_exclusive/,
      );
      await assert.rejects(
        () =>
          withActor(h.pool, h.admin, (tx) =>
            updateRecord(tx, "work_order_part_pick", pick1Id, {
              staging_spot: "Tampered",
            }),
          ),
        /part_pick_immutable/,
      );
    },
  );

  await t.test(
    "stock loss strips newest unpicked first, preserves picked kit through negative shelf, emits scoped shortage alerts, and keeps other checks independent",
    async () => {
      // Shelf on placementA currently has 6 (3 held by jobOld, 3 held by jobMid; jobKit has 3 picked).
      // Drop shelf on hand to 4 -> jobMid (newest unpicked) loses 2 units; jobOld keeps 3; jobKit keeps 3 picked.
      await withActor(h.pool, h.admin, async (tx) => {
        await lockPartReservations(tx, site.id);
        await updateRecord(tx, "part_bin", placementA.id, { on_hand: 4 });
        await reconcilePartBinReservations(tx, site.id, placementA.id);
      });
      const oldKit = await readKit(jobOld);
      const midKit = await readKit(jobMid);
      const pickedKit = await readKit(jobKit);
      assert.deepEqual(
        [
          oldKit.reservations[0]?.reserved,
          oldKit.reservations[0]?.shortage,
          midKit.reservations[0]?.reserved,
          midKit.reservations[0]?.shortage,
          pickedKit.reservations.find((r) => r.id === resKitA)?.picked,
          pickedKit.reservations.find((r) => r.id === resKitA)?.shortage,
        ],
        [3, 0, 1, 2, 3, 0],
      );
      assert.equal(
        pickedKit.readiness.find((c) => c.check === "parts_kitted")?.met,
        true,
      );
      assert.equal(
        midKit.readiness.find((c) => c.check === "parts_kitted")?.met,
        false,
      );
      assert.equal(
        midKit.readiness.find((c) => c.check === "machine_available")?.met,
        true,
      );
      assert.equal(
        midKit.readiness.find((c) => c.check === "permit_or_lockout")?.met,
        false,
      );

      // Shortage notification goes only to jobMid's assigned work person (NOT jobKit, NOT outsider).
      await dispatchEvents(h.pool);
      const shortNotifs = await h.pool.query<{
        person_id: string;
        record_id: string;
      }>(
        "SELECT person_id, record_id FROM notification WHERE kind = 'work_parts_short' ORDER BY record_id, person_id",
      );
      assert.deepEqual(shortNotifs.rows, [
        { person_id: technician, record_id: jobMid },
      ]);

      await withActor(h.pool, h.admin, async (tx) => {
        await lockPartReservations(tx, site.id);
        await updateRecord(tx, "part_bin", placementA.id, { on_hand: -2 });
        await reconcilePartBinReservations(tx, site.id, placementA.id);
      });
      assert.equal((await readKit(jobOld)).reservations[0]?.reserved, 0);
      assert.equal((await readKit(jobOld)).reservations[0]?.shortage, 3);
      assert.equal((await readKit(jobMid)).reservations[0]?.reserved, 0);
      assert.equal((await readKit(jobMid)).reservations[0]?.shortage, 3);
      const afterNeg = await readKit(jobKit);
      assert.equal(
        afterNeg.reservations.find((r) => r.id === resKitA)?.picked,
        3,
      );
      assert.equal(
        afterNeg.readiness.find((c) => c.check === "parts_kitted")?.met,
        true,
      );

      // Schedule jobKit and jobOld so start rules can be tested cleanly (WO rule 24).
      for (const id of [jobKit, jobOld]) {
        await api(planner, "POST", `/api/work-orders/${id}/plan`, {
          from: "approved",
        });
        await readyToSchedule(h.pool, h.admin, id);
        await api(planner, "POST", `/api/work-orders/${id}/schedule`, {
          from: "planned",
        });
      }

      assert.deepEqual(
        await api(
          technician,
          "POST",
          `/api/work-orders/${jobKit}/start`,
          { from: "scheduled" },
          409,
        ),
        { error: "work_order_permit_not_met" },
      );
      // Once permit_or_lockout is marked met, jobKit is fully Ready and starts cleanly.
      await api(
        technician,
        "POST",
        `/api/work-orders/${jobKit}/readiness/permit_or_lockout/mark`,
        { met: true },
      );
      const readyNow = await view(jobKit);
      assert.equal(isReady(readyNow.work_order.readiness), true);
      await api(technician, "POST", `/api/work-orders/${jobKit}/start`, {
        from: "scheduled",
      });

      // Meanwhile jobOld (parts_kitted Not met, no permit check) CAN still start (WO rule 24).
      await api(planner, "POST", `/api/work-orders/${jobOld}/start`, {
        from: "scheduled",
      });
    },
  );

  await t.test(
    "adding a new reservation to an already-ready kit clears prior kit sign-off until re-picked and re-marked",
    async () => {
      // Refill placementB by 2 so a new reservation on jobKit can be covered and picked.
      await receipt(partB.id, binB.id, 2, "extra-b");
      const extraRes = randomUUID();
      await api(planner, "POST", reservePath(jobKit), {
        kind: "reserve_part",
        reservation_id: extraRes,
        part_bin_id: placementB.id,
        quantity: 1,
      });
      const cleared = await readKit(jobKit);
      assert.equal(cleared.kit_marked_ready, false);
      assert.equal(cleared.kit_ready_at, null);
      assert.equal(
        cleared.readiness.find((c) => c.check === "parts_kitted")?.met,
        false,
      );

      await api(storekeeper, "POST", pickPath(jobKit), {
        pick_id: randomUUID(),
        reservation_id: extraRes,
        quantity: 1,
        staging_spot: "Staging Bench 4",
      });
      assert.equal(
        (await readKit(jobKit)).readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        false,
      );
      const reReady = await api<PartKitResult>(
        storekeeper,
        "POST",
        readyPath(jobKit),
        {},
      );
      assert.equal(reReady.kit_marked_ready, true);
      assert.equal(
        reReady.readiness.find((c) => c.check === "parts_kitted")?.met,
        true,
      );
    },
  );

  await t.test(
    "full stock alternative works ONLY when configured AND site has no active Storekeeper, updating on staffing changes",
    async () => {
      // Bring placementA back to 6 on hand so jobOld (3) and jobMid (3) are fully reserved (unpicked).
      await receipt(partA.id, binA.id, 8, "refill-a");
      assert.equal((await readKit(jobOld)).reservations[0]?.shortage, 0);
      assert.equal((await readKit(jobMid)).reservations[0]?.shortage, 0);

      assert.equal(
        (await view(jobOld)).work_order.readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        false,
      );

      await api(h.admin, "POST", `/api/people/${storekeeper}/end-access`, {});
      assert.deepEqual(
        await api<SiteKittingView>(
          planner,
          "GET",
          `/api/sites/${site.id}/part-kitting`,
        ),
        { allow_reserved_as_kitted: true, has_storekeeper: false },
      );
      assert.equal(
        (await view(jobOld)).work_order.readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        true,
      );

      await api(h.admin, "PUT", `/api/sites/${site.id}/part-kitting`, {
        allow_reserved_as_kitted: false,
      });
      assert.equal(
        (await view(jobOld)).work_order.readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        false,
      );

      // Re-enable allow_reserved_as_kitted -> Met again.
      await api(h.admin, "PUT", `/api/sites/${site.id}/part-kitting`, {
        allow_reserved_as_kitted: true,
      });
      assert.equal(
        (await view(jobOld)).work_order.readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        true,
      );

      const restored = await api<{ link: { token: string } }>(
        h.admin,
        "POST",
        `/api/people/${storekeeper}/restore`,
        {},
      );
      assert.deepEqual(
        await api<SiteKittingView>(
          planner,
          "GET",
          `/api/sites/${site.id}/part-kitting`,
        ),
        { allow_reserved_as_kitted: true, has_storekeeper: true },
      );
      assert.equal(
        (await view(jobOld)).work_order.readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        false,
      );

      // Removing and re-adding Storekeeper via role edit also updates readiness immediately.
      await api(h.admin, "PATCH", `/api/people/${storekeeper}/roles`, {
        scope: "site",
        site_id: site.id,
        from: ["Storekeeper"],
        roles: ["Viewer"],
      });
      assert.equal(
        (await view(jobOld)).work_order.readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        true,
      );
      await api(h.admin, "PATCH", `/api/people/${storekeeper}/roles`, {
        scope: "site",
        site_id: site.id,
        from: ["Viewer"],
        roles: ["Storekeeper"],
      });
      assert.equal(
        (await view(jobOld)).work_order.readiness.find(
          (c) => c.check === "parts_kitted",
        )?.met,
        false,
      );

      // Complete password reset link to get a fresh session for restored Storekeeper.
      const linkRes = await h.app.request(`/api/links/${restored.link.token}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client: "phone",
          device_id: randomUUID(),
          password: "example-restored-password-123",
        }),
      });
      assert.equal(linkRes.status, 200);
      const resetBody = (await linkRes.json()) as { token: string };
      tokens.set(storekeeper, resetBody.token);
    },
  );

  await t.test(
    "locked work orders block HTTP kitting, refuse offline picks, sync pull and audit match",
    async () => {
      // Cancel jobMid so it is locked.
      await api(planner, "POST", `/api/work-orders/${jobMid}/cancel`, {
        from: "approved",
        reason: "No longer needed",
      });
      assert.deepEqual(
        await api(
          storekeeper,
          "POST",
          pickPath(jobMid),
          {
            pick_id: randomUUID(),
            reservation_id: resMid,
            quantity: 1,
            staging_spot: "Bay 5",
          },
          409,
        ),
        { error: "work_order_locked" },
      );
      assert.deepEqual(
        await api(storekeeper, "POST", readyPath(jobMid), {}, 409),
        { error: "work_order_locked" },
      );

      // Sync command pick on a cancelled work order is refused with work_order_locked (same as other work_order commands).
      const lockedSyncPick = await api<PushResponse>(
        storekeeper,
        "POST",
        "/api/sync/push",
        {
          changes: [
            {
              change_id: randomUUID(),
              table: "work_order",
              record_id: jobMid,
              site_id: site.id,
              op: "command",
              fields: {
                kind: "pick_part_reservation",
                pick_id: randomUUID(),
                reservation_id: resMid,
                quantity: 1,
                staging_spot: "Bay 5",
              },
              base: {},
              made_at: new Date().toISOString(),
              made_offline: true,
            },
          ],
        },
      );
      assert.equal(lockedSyncPick.receipts[0]?.outcome, "refused");
      assert.equal(lockedSyncPick.receipts[0]?.reason, "invalid");
      assert.equal(lockedSyncPick.receipts[0]?.detail, "work_order_locked");
      assert.equal((await readKit(jobMid)).picks.length, 0);

      // Sync pull returns work_order_part_pick and work_order.parts_kit for site members, never outsiders.
      const pulled = await api<PullResponse>(
        storekeeper,
        "POST",
        "/api/sync/pull",
        { cursors: {} },
      );
      const rows =
        pulled.pages.find((page) => page.site_id === site.id)?.rows ?? [];
      const pulledOrder = workOrderOf(
        rows.find((r) => r.table === "work_order" && r.row.id === jobKit)?.row,
      );
      assert.equal(pulledOrder?.parts_kit?.marked_ready, true);
      assert.equal(pulledOrder?.parts_kit?.staging_spot, "Staging Bench 4");
      assert.equal(
        pulledOrder?.readiness.find((c) => c.check === "parts_kitted")?.met,
        true,
      );
      const pulledPicks = rows.filter(
        (r) =>
          r.table === "work_order_part_pick" && r.row.work_order_id === jobKit,
      );
      assert.equal(pulledPicks.length, 4);

      const remotePull = await api<PullResponse>(
        outsider,
        "POST",
        "/api/sync/pull",
        { cursors: {} },
      );
      assert.ok(!remotePull.sites.includes(site.id));
      assert.ok(jobRemote);

      // Audit trail on jobKit records picks, kit ready, sign-off clear, and Hum readiness recheck.
      const audit = await api<AuditPage>(
        planner,
        "GET",
        `/api/sites/${site.id}/audit?table=work_order&record=${jobKit}`,
      );
      assert.ok(
        audit.entries.some(
          (row) => row.action === "Reserved parts picked to staging",
        ),
      );
      assert.ok(
        audit.entries.some((row) => row.action === "Parts kit marked ready"),
      );
      assert.ok(
        audit.entries.some(
          (row) =>
            row.action === "Parts kit sign-off cleared" && row.source === "Hum",
        ),
      );
      assert.ok(
        audit.entries.some(
          (row) =>
            row.action === "Parts kitted rechecked" && row.source === "Hum",
        ),
      );
      const offlinePickAudit = await h.pool.query<{
        created_by: string;
        made_offline: boolean;
      }>(
        "SELECT created_by, made_offline FROM audit_entry WHERE table_name = 'work_order_part_pick' AND made_offline = true",
      );
      assert.equal(offlinePickAudit.rows.length, 1);
      assert.equal(offlinePickAudit.rows[0]?.created_by, storekeeper);
    },
  );
});
