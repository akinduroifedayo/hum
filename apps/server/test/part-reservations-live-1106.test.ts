import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AuditPage,
  type WorkOrderDetail,
  workOrderOf,
} from "@hum/session";
import type { Change, PullResponse, PushResponse } from "@hum/sync";
import { dispatchEvents } from "../src/notifications.ts";
import {
  lockPartReservations,
  reconcilePartBinReservations,
  refreshPartReadiness,
} from "../src/part-reservation-store.ts";
import type { PartSummary } from "../src/parts.ts";
import { startSyncHarness } from "./sync-harness.ts";

const pathFor = (job: string) => `/api/work-orders/${job}/part-reservations`;

interface ReservationView {
  id: string;
  queue_position: number;
  requested: number;
  picked: number;
  reserved: number;
  shortage: number;
}

interface CommandResult {
  bin: {
    id: string;
    on_hand: number;
    reserved: number;
    available: number;
    on_order: number;
  };
  work_orders: Array<{
    id: string;
    readiness: WorkOrderDetail["work_order"]["readiness"];
    reservations: ReservationView[];
  }>;
}

test("live reservations allocate, move, refill, sync and audit under the site boundary", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const planner = await h.person("Example Reservation Planner");
  const technician = await h.person("Example Assigned Technician");
  const otherTechnician = await h.person("Example Other Technician");
  const outsider = await h.person("Example Outside Planner");
  const site = await h.createSite("Example Assembly", [planner], ["Planner"]);
  const otherSite = await h.createSite(
    "Example Packaging",
    [outsider],
    ["Planner"],
  );
  const { placement, part, bin, location, otherLocation } = await withActor(
    h.pool,
    h.admin,
    async (tx) => {
      for (const person of [technician, otherTechnician])
        await createRecord(tx, "site_member", {
          site_id: site.id,
          person_id: person,
          roles: ["Technician"],
        });
      const store = await createRecord(tx, "storeroom", {
        site_id: site.id,
        name: "Example Store",
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id: store.id,
        name: "A01",
      });
      const part = await createRecord(tx, "part", {
        site_id: site.id,
        organisation_id: site.organisation_id,
        name: "Example seal",
        code: "SEAL-TEST",
        stock_unit: "each",
      });
      const placement = await createRecord(tx, "part_bin", {
        site_id: site.id,
        storeroom_id: store.id,
        bin_id: bin.id,
        part_id: part.id,
        on_order: 7,
      });
      const location = await createRecord(tx, "location", {
        site_id: site.id,
        name: "Example Line",
      });
      const otherLocation = await createRecord(tx, "location", {
        site_id: otherSite.id,
        name: "Example Other Line",
      });
      return { placement, part, bin, location, otherLocation };
    },
  );
  const tokens = new Map<string, string>();
  for (const person of [
    planner,
    technician,
    otherTechnician,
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
  async function receipt(quantity: number, source_ref: string) {
    return api<{ posted_count: number }>(
      h.admin,
      "POST",
      `/api/sites/${site.id}/parts/opening-balances`,
      {
        source: "person",
        rows: [
          {
            source_ref,
            part_id: part.id,
            bin_id: bin.id,
            quantity,
            unit_cost: 2,
          },
        ],
      },
    );
  }
  const view = (id: string) =>
    api<WorkOrderDetail>(planner, "GET", `/api/work-orders/${id}`);
  const readLines = (id: string) =>
    api<{ reservations: ReservationView[] }>(planner, "GET", pathFor(id));
  const first = await job("Replace first seal");
  const second = await job("Replace second seal");
  const destination = await job("Replace third seal");
  const other = await job(
    "Replace remote seal",
    outsider,
    otherSite.id,
    otherLocation.id,
  );
  for (const id of [first, second, destination])
    await api(planner, "PUT", `/api/work-orders/${id}/readiness/parts_kitted`, {
      applies: true,
    });
  const settingPath = `/api/sites/${site.id}/part-kitting`;
  await api(
    planner,
    "PUT",
    settingPath,
    { allow_reserved_as_kitted: true },
    403,
  );
  await api(h.admin, "PUT", settingPath, { allow_reserved_as_kitted: true });
  await api(planner, "PATCH", `/api/work-orders/${second}`, {
    lead_id: technician,
    assignee_ids: [otherTechnician],
  });
  // Keep the old assignment alert outside the shortage's grouping window.
  await h.pool.query(
    "UPDATE hum_event SET created_at = created_at - interval '5 minutes' WHERE kind = 'work_assigned' AND record_id = $1",
    [second],
  );
  for (const person of [technician, otherTechnician])
    await api(person, "PUT", `/api/notification-settings?site=${site.id}`, {
      version: 0,
      choices: { work_parts_short: { push: person === technician } },
      quiet: null,
      any_hour_urgent: false,
    });
  await receipt(5, "initial-stock");
  const reserve = (quantity: number) => ({
    kind: "reserve_part" as const,
    reservation_id: randomUUID(),
    part_bin_id: placement.id,
    quantity,
  });
  const needA = reserve(4);
  const needB = reserve(3);

  await t.test(
    "concurrent 4 and 3 requests against 5 preserve the creation queue",
    async () => {
      // Park the first legitimate writer in the shared lock queue before sending
      // the second, then release the gate while both requests are still active.
      const gate = await h.pool.connect();
      let firstRequest: Promise<CommandResult> | undefined;
      let secondRequest: Promise<CommandResult> | undefined;
      try {
        await gate.query("BEGIN");
        await lockPartReservations({ client: gate, actor: h.admin }, site.id);
        const waitFor = async (count: number) => {
          for (let attempt = 0; attempt < 200; attempt++) {
            const { rows } = await gate.query<{ n: number }>(
              `SELECT count(*)::int AS n FROM pg_locks waiting JOIN pg_locks own
             USING (locktype, classid, objid, objsubid)
             WHERE own.pid = pg_backend_pid() AND own.granted
               AND waiting.locktype = 'advisory' AND NOT waiting.granted`,
            );
            if ((rows[0]?.n ?? 0) >= count) return;
            await setTimeout(10);
          }
          assert.fail("reservations did not reach the shared transaction lock");
        };
        firstRequest = api<CommandResult>(
          planner,
          "POST",
          pathFor(first),
          needA,
        );
        await waitFor(1);
        secondRequest = api<CommandResult>(
          planner,
          "POST",
          pathFor(second),
          needB,
        );
        await waitFor(2);
      } finally {
        await gate.query("ROLLBACK");
        gate.release();
        await Promise.all([firstRequest, secondRequest]);
      }
      const [a] = (await readLines(first)).reservations;
      const [b] = (await readLines(second)).reservations;
      assert.ok(a && b && a.queue_position < b.queue_position);
      assert.deepEqual(
        [a.reserved, a.shortage, b.reserved, b.shortage],
        [4, 0, 1, 2],
      );
      assert.equal((await view(first)).work_order.readiness[0]?.met, true);
      assert.equal((await view(second)).work_order.readiness[0]?.met, false);
      assert.deepEqual((await secondRequest)?.bin, {
        id: placement.id,
        on_hand: 5,
        reserved: 5,
        available: 0,
        on_order: 7,
      });
    },
  );

  await t.test(
    "shortage beats a manual mark, and event delivery is scoped, preferred and deduplicated",
    async () => {
      const marked = await api<WorkOrderDetail>(
        planner,
        "POST",
        `/api/work-orders/${second}/readiness/parts_kitted/mark`,
        { met: true },
      );
      assert.equal(marked.work_order.readiness[0]?.met, false);
      const change: Change = {
        change_id: randomUUID(),
        table: "work_order",
        record_id: second,
        site_id: site.id,
        op: "command",
        fields: { kind: "readiness_mark", check: "parts_kitted", met: true },
        base: {},
        made_at: new Date().toISOString(),
        made_offline: true,
      };
      for (const replayed of [undefined, true]) {
        const pushed = await api<PushResponse>(
          planner,
          "POST",
          "/api/sync/push",
          { changes: [change] },
        );
        assert.equal(pushed.receipts[0]?.outcome, "applied");
        assert.equal(pushed.receipts[0]?.replayed, replayed);
        assert.equal((await view(second)).work_order.readiness[0]?.met, false);
      }
      const pushes = (await dispatchEvents(h.pool)).filter(
        (p) => p.kind === "work_parts_short",
      );
      assert.deepEqual(
        pushes.map((p) => p.person_id),
        [technician],
      );
      assert.ok(
        (await dispatchEvents(h.pool)).every(
          (p) => p.kind !== "work_parts_short",
        ),
      );
      const told = await h.pool.query<{ person_id: string }>(
        "SELECT person_id FROM notification WHERE kind = 'work_parts_short' AND record_id = $1",
        [second],
      );
      assert.deepEqual(
        told.rows.map((row) => row.person_id).sort(),
        [technician, otherTechnician].sort(),
      );
    },
  );

  await t.test(
    "a move keeps the picked kit and queue, updates both jobs and replays once",
    async () => {
      const change: Change = {
        change_id: randomUUID(),
        table: "work_order",
        record_id: first,
        site_id: site.id,
        op: "command",
        fields: {
          kind: "move_part_reservation",
          reservation_id: randomUUID(),
          source_id: needA.reservation_id,
          destination_work_order_id: destination,
          quantity: 2,
        },
        base: {},
        made_at: new Date().toISOString(),
        made_offline: true,
      };
      await api(
        planner,
        "POST",
        pathFor(first),
        { ...change.fields, destination_work_order_id: other },
        404,
      );
      await api(technician, "POST", pathFor(first), change.fields, 403);
      await api(outsider, "GET", pathFor(first), undefined, 404);
      await api(outsider, "POST", pathFor(first), change.fields, 404);

      const review = () =>
        api<CommandResult & { before: CommandResult; review_token: string }>(
          planner,
          "POST",
          `${pathFor(first)}/preview`,
          change.fields,
        );
      const initial = await review();

      await withActor(h.pool, h.admin, async (tx) => {
        await lockPartReservations(tx, site.id);
        // Fixture for the staging flow. Picking removes units from the shelf.
        await updateRecord(
          tx,
          "work_order_part_reservation",
          needA.reservation_id,
          { picked: 1, reserved: 3 },
        );
        await updateRecord(tx, "part_bin", placement.id, { on_hand: 4 });
        await reconcilePartBinReservations(tx, site.id, placement.id);
      });
      // Two still fit, but the reviewed stock and picked quantities changed.
      const stale = { ...change.fields, review_token: initial.review_token };
      assert.deepEqual(await api(planner, "POST", pathFor(first), stale, 409), {
        error: "part_reservation_review_required",
      });
      await api(planner, "POST", pathFor(first), change.fields, 409);
      const refused = await api<PushResponse>(
        planner,
        "POST",
        "/api/sync/push",
        {
          changes: [{ ...change, change_id: randomUUID(), fields: stale }],
        },
      );
      assert.equal(refused.receipts[0]?.outcome, "refused");
      assert.deepEqual((await readLines(destination)).reservations, []);
      assert.equal((await readLines(first)).reservations[0]?.reserved, 3);
      const preview = await review();
      assert.match(preview.review_token, /^[a-f0-9]{64}$/);
      assert.notEqual(initial.review_token, preview.review_token);
      change.fields.review_token = preview.review_token;
      await api(
        planner,
        "POST",
        pathFor(first),
        { ...change.fields, quantity: 1 },
        409,
      );
      assert.equal(
        preview.before.work_orders.find((row) => row.id === first)?.readiness[0]
          ?.met,
        true,
      );
      assert.equal(
        preview.work_orders.find((row) => row.id === first)?.readiness[0]?.met,
        false,
      );
      assert.equal(
        preview.work_orders.find((row) => row.id === destination)?.readiness[0]
          ?.met,
        true,
      );
      assert.deepEqual((await readLines(destination)).reservations, []);
      const pushes = await Promise.all(
        [change, change].map((sent) =>
          api<PushResponse>(planner, "POST", "/api/sync/push", {
            changes: [sent],
          }),
        ),
      );
      assert.ok(
        pushes.every((push) => push.receipts[0]?.outcome === "applied"),
      );
      assert.equal(
        pushes.filter((push) => push.receipts[0]?.replayed === true).length,
        1,
      );
      const replay = await api<CommandResult>(
        planner,
        "POST",
        pathFor(first),
        change.fields,
      );
      assert.deepEqual(replay.bin, {
        id: placement.id,
        on_hand: 4,
        reserved: 4,
        available: 0,
        on_order: 7,
      });
      assert.deepEqual(replay.work_orders, preview.work_orders);
      const sourceJob = replay.work_orders.find((wo) => wo.id === first);
      const targetJob = replay.work_orders.find((wo) => wo.id === destination);
      assert.equal(sourceJob?.reservations[0]?.picked, 1);
      assert.equal(sourceJob?.reservations[0]?.shortage, 2);
      assert.equal(targetJob?.reservations[0]?.reserved, 2);
      assert.equal(
        targetJob?.reservations[0]?.queue_position,
        sourceJob?.reservations[0]?.queue_position,
      );
      assert.equal(sourceJob?.readiness[0]?.met, false);
      assert.equal(targetJob?.readiness[0]?.met, true);
      assert.equal(
        (
          await api<PushResponse>(planner, "POST", "/api/sync/push", {
            changes: [{ ...change, fields: { ...change.fields, quantity: 1 } }],
          })
        ).receipts[0]?.outcome,
        "refused",
      );
      await api(
        planner,
        "POST",
        pathFor(first),
        { ...change.fields, reservation_id: randomUUID(), quantity: 2 },
        409,
      );
      const audit = await api<AuditPage>(
        planner,
        "GET",
        `/api/sites/${site.id}/audit?table=work_order&record=${destination}`,
      );
      assert.equal(
        audit.entries.filter(
          (row) =>
            row.action === "Part reservation moved here" &&
            row.recordId === destination,
        ).length,
        1,
      );
      assert.ok(
        audit.entries.some(
          (row) =>
            row.action === "Parts kitted rechecked" && row.source === "Hum",
        ),
      );
      const made = await h.pool.query<{
        created_by: string;
        made_offline: boolean;
      }>(
        "SELECT created_by, made_offline FROM audit_entry WHERE table_name = 'work_order_part_reservation' AND record_id = $1",
        [change.fields.reservation_id],
      );
      assert.deepEqual(made.rows, [
        { created_by: planner, made_offline: true },
      ]);
    },
  );

  await t.test(
    "receipts refill oldest first, and pulls return matching bin and readiness results",
    async () => {
      await receipt(2, "receipt-stock");
      await receipt(2, "receipt-stock");
      const { part: catalogue } = await api<{ part: PartSummary }>(
        planner,
        "GET",
        `/api/sites/${site.id}/parts/${part.id}`,
      );
      assert.deepEqual(catalogue.totals, {
        on_hand: 6,
        reserved: 6,
        available: 0,
        on_order: 7,
      });
      assert.equal((await readLines(first)).reservations[0]?.shortage, 0);
      assert.equal((await readLines(second)).reservations[0]?.shortage, 2);
      const pulled = await api<PullResponse>(
        planner,
        "POST",
        "/api/sync/pull",
        { cursors: {} },
      );
      const rows =
        pulled.pages.find((page) => page.site_id === site.id)?.rows ?? [];
      assert.equal(
        rows.find(
          (row) => row.table === "part_bin" && row.row.id === placement.id,
        )?.row.reserved,
        6,
      );
      assert.equal(
        rows.find(
          (row) =>
            row.table === "work_order_part_reservation" &&
            row.row.id === needB.reservation_id,
        )?.row.shortage,
        2,
      );
      assert.equal(
        workOrderOf(
          rows.find(
            (row) => row.table === "work_order" && row.row.id === second,
          )?.row,
        )?.readiness[0]?.met,
        false,
      );
      const remote = await api<PullResponse>(
        outsider,
        "POST",
        "/api/sync/pull",
        { cursors: {} },
      );
      assert.ok(!remote.sites.includes(site.id));
      await receipt(2, "receipt-stock-2");
      assert.equal((await view(second)).work_order.readiness[0]?.met, true);
    },
  );

  await t.test(
    "a destination shortage invalidates review even when the entire source hold still fits",
    async () => {
      const move = {
        kind: "move_part_reservation",
        reservation_id: randomUUID(),
        source_id: needA.reservation_id,
        destination_work_order_id: second,
        quantity: 3,
      };
      const preview = () =>
        api<CommandResult & { review_token: string }>(
          planner,
          "POST",
          `${pathFor(first)}/preview`,
          move,
        );
      const initial = await preview();
      const target = (result: CommandResult) =>
        result.work_orders.find((row) => row.id === second);
      assert.equal(target(initial)?.readiness[0]?.met, true);
      await withActor(h.pool, h.admin, async (tx) => {
        await lockPartReservations(tx, site.id);
        await updateRecord(tx, "part_bin", placement.id, { on_hand: 7 });
        await reconcilePartBinReservations(tx, site.id, placement.id);
      });
      assert.deepEqual(
        await api(
          planner,
          "POST",
          pathFor(first),
          {
            ...move,
            review_token: initial.review_token,
          },
          409,
        ),
        { error: "part_reservation_review_required" },
      );
      assert.equal((await readLines(first)).reservations[0]?.reserved, 3);
      assert.equal((await readLines(second)).reservations.length, 1);
      const refreshed = await preview();
      assert.notEqual(refreshed.review_token, initial.review_token);
      assert.equal(target(refreshed)?.readiness[0]?.met, false);
      assert.equal(
        target(refreshed)?.reservations.find(
          (row) => row.id === needB.reservation_id,
        )?.shortage,
        1,
      );
      await receipt(1, "restore-stock");
    },
  );

  await t.test(
    "site policy, other kit requirements and stock loss affect stored readiness",
    async () => {
      await api(h.admin, "PUT", settingPath, {
        allow_reserved_as_kitted: false,
      });
      assert.equal((await view(second)).work_order.readiness[0]?.met, false);
      await api(h.admin, "PUT", settingPath, {
        allow_reserved_as_kitted: true,
      });
      assert.equal((await view(second)).work_order.readiness[0]?.met, true);
      await withActor(h.pool, h.admin, async (tx) => {
        await lockPartReservations(tx, site.id);
        await updateRecord(tx, "work_order", second, {
          parts_non_stock_pending: true,
        });
        await refreshPartReadiness(tx, site.id, [second]);
      });
      assert.equal((await view(second)).work_order.readiness[0]?.met, false);
      await withActor(h.pool, h.admin, async (tx) => {
        await lockPartReservations(tx, site.id);
        await updateRecord(tx, "part_bin", placement.id, { on_hand: 1 });
        await reconcilePartBinReservations(tx, site.id, placement.id);
      });
      assert.equal((await readLines(first)).reservations[0]?.picked, 1);
      assert.equal((await readLines(second)).reservations[0]?.reserved, 0);
      assert.equal((await readLines(second)).reservations[0]?.shortage, 3);
    },
  );

  await t.test(
    "a picked kit at a staffed site still needs sign-off",
    async () => {
      await receipt(10, "pick-stock");
      await withActor(h.pool, h.admin, async (tx) => {
        await lockPartReservations(tx, site.id);
        await createRecord(tx, "site_member", {
          site_id: site.id,
          person_id: h.admin,
          roles: ["Storekeeper"],
        });
        await updateRecord(tx, "work_order", second, {
          parts_non_stock_pending: false,
        });
        await updateRecord(
          tx,
          "work_order_part_reservation",
          needB.reservation_id,
          { picked: 3, reserved: 0 },
        );
        await updateRecord(tx, "part_bin", placement.id, { on_hand: 8 });
        await reconcilePartBinReservations(tx, site.id, placement.id);
      });
      assert.equal((await readLines(second)).reservations[0]?.shortage, 0);
      assert.equal((await view(second)).work_order.readiness[0]?.met, false);
      await withActor(h.pool, h.admin, async (tx) => {
        await lockPartReservations(tx, site.id);
        await updateRecord(tx, "work_order", second, {
          parts_kit_marked_ready: true,
        });
        await refreshPartReadiness(tx, site.id, [second]);
      });
      assert.equal((await view(second)).work_order.readiness[0]?.met, true);
    },
  );
});
