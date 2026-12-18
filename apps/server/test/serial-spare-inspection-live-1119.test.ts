import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { checkSchemaContract, createRecord, withActor } from "@hum/db";
import type { AuditPage } from "@hum/session";
import { parseSerialSpares, serialSparesPath } from "@hum/session";
import type { Change } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { serialSparesDevice } from "../../mobile/src/parts/serial-spares-device.ts";
import type { ConflictsView } from "../src/conflicts.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { applyPartMovement } from "../src/part-movements.ts";
import type {
  SerialSpareInspectionService,
  submitSerialInspection,
} from "../src/serial-spare-inspection-store.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

test("serial inspection and release commit separately and only once", async (t) => {
  let clock = Date.now();
  const db = await startSyncHarness({ now: () => clock });
  t.after(() => db.close());
  assert.deepEqual(await checkSchemaContract(db.pool), []);

  const technician = await db.person("Repair Technician");
  const lead = await db.person("Affected Work Lead");
  const keeper = await db.person("Release Storekeeper");
  const manager = await db.person("Site Manager");
  const planner = await db.person("Repair Planner");
  const supervisor = await db.person("Repair Supervisor");
  const site = await db.createSite(
    "Serial Test",
    [technician, lead],
    ["Technician"],
  );
  const otherSite = await db.createSite("Other Site", []);
  const currency = "EUR";
  await noCloseOutRequired(db.pool, site.id);
  const {
    cycle,
    failedCycle,
    uncostedCycle,
    fallbackCycle,
    offlineCycle,
    closedCycle,
    unseenCycle,
    seenCycle,
    retiredCycle,
    pumpAsset,
    cancelledCycle,
    reservation,
    servicedOrder,
    stock,
    repairCostId,
    part,
    emptyTrackedPart,
    order,
  } = await withActor(db.appPool, db.admin, async (tx) => {
    for (const [person, role] of [
      [keeper, "Storekeeper"],
      [manager, "Manager"],
      [planner, "Planner"],
      [supervisor, "Supervisor"],
    ])
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const room = await createRecord(tx, "storeroom", {
      site_id: site.id,
      name: "Example Store",
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      name: "Example Shelf",
    });
    const part = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: site.id,
      name: "Example Pump",
      code: "PUMP-1119",
      stock_unit: "each",
    });
    const emptyTrackedPart = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: site.id,
      name: "Example spare",
      code: "EMPTY-1119",
      stock_unit: "each",
      tracks_serial_spares: true,
    });
    const stock = await createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      bin_id: bin.id,
      part_id: part.id,
    });
    const location = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Example Repair Bay",
    });
    const pumpAsset = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: location.id,
      name: "Example Pump Assembly",
    });
    const order = await createRecord(tx, "work_order", {
      asset_id: pumpAsset.id,
      site_id: site.id,
      location_id: location.id,
      title: "Repair example pump",
      lead_id: technician,
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(Date.now() + 24 * 3_600_000),
    });
    const servicedOrder = await createRecord(tx, "work_order", {
      site_id: site.id,
      location_id: location.id,
      title: "Fit example pump",
      lead_id: lead,
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(Date.now() + 24 * 3_600_000),
    });
    const reservation = await createRecord(tx, "work_order_part_reservation", {
      id: randomUUID(),
      site_id: site.id,
      work_order_id: servicedOrder.id,
      part_bin_id: stock.id,
      requested: 1,
      reserved: 1,
    });
    const repairCostId = randomUUID();
    await tx.client.query(
      `INSERT INTO work_order_other_cost (id, site_id, work_order_id, kind, description,
         amount, category_key) VALUES ($1, $2, $3, 'added', 'Pump repair', 40, 'other')`,
      [repairCostId, site.id, order.id],
    );
    const createCycle = async (
      serial: string,
      noCost = false,
      repairOrder = order.id,
    ) => {
      const issue = await createRecord(tx, "part_movement", {
        id: randomUUID(),
        site_id: site.id,
        part_bin_id: stock.id,
        part_id: part.id,
        work_order_id: servicedOrder.id,
        location_id: location.id,
        quantity: 1,
        unit_cost: noCost ? 0 : 12.5,
        amount: noCost ? 0 : 12.5,
        no_cost: noCost,
        currency,
        made_at: new Date(),
      });
      return {
        issue,
        ...(await createRecord(tx, "serial_spare_repair_cycle", {
          id: randomUUID(),
          site_id: site.id,
          part_bin_id: stock.id,
          part_id: part.id,
          repair_work_order_id: repairOrder,
          serial_number: serial,
          original_issue_id: issue.id,
          repair_cost_id: serial === "EX-001" ? repairCostId : null,
        })),
      };
    };
    return {
      cycle: await createCycle("EX-001"),
      failedCycle: await createCycle("EX-002"),
      uncostedCycle: await createCycle("EX-003", true),
      fallbackCycle: await createCycle("EX-004"),
      offlineCycle: await createCycle("EX-005"),
      closedCycle: await createCycle("EX-006"),
      unseenCycle: await createCycle("EX-008"),
      seenCycle: await createCycle("EX-009"),
      retiredCycle: await createCycle("EX-010"),
      pumpAsset,
      cancelledCycle: await createCycle("EX-007", false, servicedOrder.id),
      stock,
      reservation,
      servicedOrder,
      repairCostId,
      part,
      emptyTrackedPart,
      order,
    };
  });

  type Command = Parameters<typeof submitSerialInspection>[3];
  const sessions = new Map(
    await Promise.all(
      [technician, keeper, manager, planner, supervisor, db.admin].map(
        async (person) => [person, (await db.signIn(person)).token] as const,
      ),
    ),
  );
  const headers = (actor: string) => ({
    ...db.bearer(sessions.get(actor) ?? ""),
    origin: "https://hum.example.test",
    "content-type": "application/json",
  });
  const path = (siteId: string, cycleId: string) =>
    `/api/sites/${siteId}/serial-spare-cycles/${cycleId}`;
  async function read(actor: string, cycleId: string) {
    const result = await db.app.request(path(site.id, cycleId), {
      headers: headers(actor),
    });
    assert.equal(result.status, 200);
    const record = (await result.json()) as Awaited<
      ReturnType<SerialSpareInspectionService["read"]>
    >;
    assert.ok(record);
    return record;
  }
  async function list(actor: string, partId = part.id) {
    const result = await db.app.request(serialSparesPath(site.id, partId), {
      headers: headers(actor),
    });
    assert.equal(result.status, 200);
    return parseSerialSpares(await result.json());
  }
  assert.deepEqual(await list(technician, emptyTrackedPart.id), {
    tracked: true,
    spares: [],
  });
  assert.equal(
    (
      await db.app.request(serialSparesPath(otherSite.id, part.id), {
        headers: headers(technician),
      })
    ).status,
    404,
  );
  const waiting = (await list(technician)).spares[0];
  assert.equal(waiting?.cycle.serial_number, "EX-001");
  assert.equal(waiting?.eligibility.inspect, true);
  assert.equal(waiting?.eligibility.release, false);
  assert.ok(waiting?.repair_order?.code);
  const write = async (actorId: string, command: Command, siteId = site.id) => {
    const data =
      command.kind === "inspect"
        ? { kind: command.kind, id: command.id, outcome: command.outcome }
        : {
            kind: command.kind,
            id: command.id,
            inspection_id: command.inspectionId,
          };
    const response = await db.app.request(
      `${path(siteId, command.cycleId)}/actions`,
      {
        method: "POST",
        headers: headers(actorId),
        body: JSON.stringify(data),
      },
    );
    const result = (await response.json()) as
      | { error: string }
      | Exclude<
          Awaited<ReturnType<typeof submitSerialInspection>>,
          { kind: "deny" }
        >;
    if ("error" in result) {
      assert.equal(
        response.status,
        result.error === "not_found"
          ? 404
          : result.error === "forbidden"
            ? 403
            : 409,
      );
      return { kind: "deny", reason: result.error };
    }
    assert.equal(response.status, 200);
    return result;
  };

  const pass = {
    kind: "inspect",
    id: randomUUID(),
    cycleId: cycle.id,
    outcome: "pass",
  } satisfies Command;
  const release = {
    kind: "release",
    id: randomUUID(),
    cycleId: cycle.id,
    inspectionId: pass.id,
  } satisfies Command;
  assert.deepEqual(await write(technician, pass, otherSite.id), {
    kind: "deny",
    reason: "not_found",
  });
  assert.deepEqual(await write(keeper, release), {
    kind: "deny",
    reason: "inspection_required",
  });
  const inspections = await Promise.all([
    write(technician, pass),
    write(technician, pass),
  ]);
  assert.deepEqual(inspections.map((result) => result.kind).sort(), [
    "record",
    "replay",
  ]);
  assert.equal((await read(keeper, cycle.id)).eligibility.release, true);
  const ready = (await list(keeper)).spares.find(
    (spare) => spare.cycle.id === cycle.id,
  );
  assert.equal(ready?.eligibility.release, true);
  assert.ok(ready?.inspector?.name);
  assert.ok(Number.isFinite(Date.parse(ready?.inspector?.at ?? "")));
  assert.equal(ready?.return_bin, "Example Store / Example Shelf");
  assert.equal((await read(manager, cycle.id)).eligibility.release, false);
  assert.deepEqual(await write(manager, release), {
    kind: "deny",
    reason: "forbidden",
  });
  const fail = {
    ...pass,
    id: randomUUID(),
    cycleId: failedCycle.id,
    outcome: "fail",
  } satisfies Command;
  assert.equal((await write(technician, fail)).kind, "record");
  assert.deepEqual(
    await write(keeper, {
      ...release,
      cycleId: failedCycle.id,
      inspectionId: fail.id,
    }),
    {
      kind: "deny",
      reason: "inspection_required",
    },
  );
  const shortage = await db.pool.query(
    "SELECT reserved, shortage FROM work_order_part_reservation WHERE id = $1",
    [reservation.id],
  );
  assert.deepEqual(shortage.rows, [{ reserved: "0.000", shortage: "1.000" }]);

  assert.deepEqual(await write(technician, fail), { kind: "replay" });
  const uncostedPass = { ...pass, id: randomUUID(), cycleId: uncostedCycle.id };
  assert.equal((await write(technician, uncostedPass)).kind, "record");
  const uncostedRelease = {
    ...release,
    id: randomUUID(),
    cycleId: uncostedCycle.id,
    inspectionId: uncostedPass.id,
  };
  assert.deepEqual(await write(keeper, uncostedRelease), {
    kind: "deny",
    reason: "serial_spare_issue_cost_missing",
  });
  const rolledBack = await db.pool.query(
    "SELECT id FROM serial_spare_action WHERE id = $1",
    [uncostedRelease.id],
  );
  assert.equal(rolledBack.rowCount, 0);

  const genericReturn = () =>
    withActor(db.appPool, keeper, (tx) =>
      applyPartMovement(tx, site.id, {
        kind: "return",
        id: randomUUID(),
        issue: cycle.issue.id,
        quantity: 1000,
        seen: null,
      }),
    );
  assert.deepEqual(await genericReturn(), {
    error: "serial_spare_requires_release",
  });
  const releases = await Promise.all([
    write(keeper, release),
    write(keeper, { ...release, id: randomUUID() }),
  ]);
  assert.deepEqual(releases.map((result) => result.kind).sort(), [
    "deny",
    "record",
  ]);
  assert.deepEqual(await genericReturn(), {
    error: "serial_spare_requires_release",
  });
  assert.equal(
    ready?.projected_available,
    Number(
      (
        await db.pool.query(
          "SELECT on_hand - reserved AS available FROM part_bin WHERE id = $1",
          [stock.id],
        )
      ).rows[0].available,
    ),
  );
  const serialRead = await db.app.request(path(site.id, cycle.id), {
    headers: headers(keeper),
  });
  assert.equal(serialRead.status, 200);
  const serial = (await serialRead.json()) as Awaited<
    ReturnType<SerialSpareInspectionService["read"]>
  >;
  assert.ok(serial && serial.state.kind === "released");
  assert.equal(serial.cycle.serial_number, "EX-001");
  assert.equal(serial.cycle.repair_cost_id, repairCostId);
  const releaseId = serial.state.release.id;
  const deniedRead = await db.app.request(path(otherSite.id, cycle.id), {
    headers: headers(keeper),
  });
  assert.equal(deniedRead.status, 404);
  const token = sessions.get(keeper);
  assert.ok(token);
  const synced = (
    await db.httpTransport(token).pull({ cursors: {} })
  ).pages.flatMap((page) => page.rows);
  assert.ok(
    synced.some(
      (row) =>
        row.table === "serial_spare_repair_cycle" &&
        row.row.id === cycle.id &&
        row.row.serial_number === "EX-001",
    ),
  );
  const syncedRelease = synced.find(
    (row) => row.table === "serial_spare_action" && row.row.id === releaseId,
  )?.row;
  assert.ok(syncedRelease);
  assert.equal(syncedRelease.passing_inspection_id, pass.id);
  assert.ok(!("passing_kind" in syncedRelease));
  const repairCosts = await db.pool.query(
    "SELECT id, amount FROM work_order_other_cost WHERE work_order_id = $1",
    [order.id],
  );
  assert.deepEqual(repairCosts.rows, [{ id: repairCostId, amount: "40.00" }]);
  const ledger = await db.pool.query(
    `SELECT m.issue_id, m.quantity, m.receipt_unit_cost, b.on_hand, c.stock_value
     FROM part_movement m JOIN part_bin b ON b.id = m.part_bin_id
     JOIN part_site_cost c ON c.site_id = m.site_id AND c.part_id = m.part_id
     WHERE m.issue_id = $1`,
    [cycle.issue.id],
  );
  assert.deepEqual(ledger.rows, [
    {
      issue_id: cycle.issue.id,
      quantity: "1.000",
      receipt_unit_cost: "12.5000",
      on_hand: "1.000",
      stock_value: "12.5000",
    },
  ]);

  const nextIssue = await withActor(db.appPool, technician, (tx) =>
    applyPartMovement(tx, site.id, {
      kind: "issue",
      id: randomUUID(),
      bin: stock.id,
      order: servicedOrder.id,
      checkpoint: null,
      asset: null,
      centre: null,
      reason: null,
      quantity: 1000,
      seen: null,
    }),
  );
  assert.ok("movement" in nextIssue);
  assert.equal(nextIssue.movement.unit_cost, "12.5000");
  assert.equal(nextIssue.on_hand, 0);
  await dispatchEvents(db.appPool);
  await dispatchEvents(db.appPool);
  const alerts = await db.pool.query(
    "SELECT person_id, record_id FROM notification WHERE kind = 'serial_spare_inspection_failed'",
  );
  assert.deepEqual(alerts.rows, [
    { person_id: lead, record_id: servicedOrder.id },
  ]);

  const audit = await db.pool.query(
    `SELECT after_value->>'kind' AS kind, created_by
     FROM audit_entry WHERE table_name = 'serial_spare_action' AND after_value->>'cycle_id' = $1
     ORDER BY id`,
    [cycle.id],
  );
  assert.deepEqual(audit.rows, [
    { kind: "inspect", created_by: technician },
    { kind: "release", created_by: keeper },
  ]);

  const auditResponse = await db.app.request(
    `/api/sites/${site.id}/audit?table=work_order&record=${order.id}`,
    { headers: headers(keeper) },
  );
  assert.equal(auditResponse.status, 200);
  const trail = (await auditResponse.json()) as AuditPage;
  const countActions = (action: string) =>
    trail.entries.filter((event) => event.action === action).length;
  assert.equal(countActions("A serialised spare passed inspection"), 2);
  assert.equal(countActions("A serialised spare failed inspection"), 1);
  assert.equal(countActions("Released a serialised spare to stock"), 1);

  await withActor(db.appPool, db.admin, async (tx) => {
    await tx.client.query(
      "UPDATE site_member SET deleted_at = now() WHERE person_id = $1 AND site_id = $2",
      [keeper, site.id],
    );
  });
  const fallbackPass = { ...pass, cycleId: fallbackCycle.id, id: randomUUID() };
  const fallbackRelease = {
    ...release,
    id: randomUUID(),
    cycleId: fallbackCycle.id,
    inspectionId: fallbackPass.id,
  };
  assert.deepEqual(await write(manager, fallbackPass), {
    kind: "deny",
    reason: "forbidden",
  });
  await withActor(db.appPool, db.admin, async (tx) => {
    await tx.client.query(
      "UPDATE site_member SET roles = ARRAY['Manager', 'Technician'] WHERE person_id = $1 AND site_id = $2",
      [manager, site.id],
    );
  });
  assert.equal((await write(manager, fallbackPass)).kind, "record");
  assert.equal((await write(manager, fallbackRelease)).kind, "record");

  const offlinePass = (cycleId: string): Change => ({
    change_id: randomUUID(),
    record_id: randomUUID(),
    table: "serial_spare_action",
    op: "create",
    fields: { cycle_id: cycleId, outcome: "pass" },
    site_id: site.id,
    made_at: new Date(clock).toISOString(),
    made_offline: true,
    base: {},
  });
  async function push(actor: string, change: Change) {
    const bearer = sessions.get(actor);
    assert.ok(bearer);
    const receipt = (await db.httpTransport(bearer).push({ changes: [change] }))
      .receipts[0];
    assert.ok(receipt);
    return receipt;
  }
  async function work(
    actor: string,
    id: string,
    action: string,
    fields: object,
  ) {
    const response = await db.app.request(`/api/work-orders/${id}/${action}`, {
      method: "POST",
      headers: headers(actor),
      body: JSON.stringify(fields),
    });
    assert.equal(response.status, 200, await response.text());
  }
  const offline = offlinePass(offlineCycle.id);
  assert.equal(
    (
      await push(manager, {
        ...offline,
        change_id: randomUUID(),
        fields: { ...offline.fields, kind: "release" },
      })
    ).outcome,
    "refused",
  );
  assert.equal((await push(technician, offline)).outcome, "applied");
  assert.equal((await push(technician, offline)).replayed, true);
  assert.equal(
    (
      await push(technician, {
        ...offline,
        fields: { ...offline.fields, outcome: "fail" },
      })
    ).outcome,
    "refused",
  );

  await work(planner, order.id, "plan", { from: "approved" });
  await readyToSchedule(db.pool, planner, order.id);
  await work(planner, order.id, "schedule", { from: "planned" });
  await work(technician, order.id, "start", { from: "scheduled" });
  const versionSql =
    "SELECT (field_versions ->> 'status')::int AS version FROM work_order WHERE id = $1";
  const beforeComplete = await db.pool.query<{ version: number }>(versionSql, [
    order.id,
  ]);
  const cachedVersion = beforeComplete.rows[0]?.version;
  assert.ok(cachedVersion);
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  store.applyPull({
    sites: [site.id],
    pages: [
      {
        site_id: site.id,
        cursor: "work-order-only",
        more: false,
        rows: [
          {
            table: "work_order",
            row: {
              id: order.id,
              site_id: site.id,
              version: cachedVersion,
              field_versions: { status: cachedVersion },
              status: "in_progress",
            },
          },
        ],
      },
    ],
  });
  const device = serialSparesDevice({ store: () => store, onWrite: () => {} });
  device.save(site.id, part.id, await list(technician));
  assert.equal(
    store.record("serial_spare_repair_cycle", unseenCycle.id),
    undefined,
  );
  assert.equal(
    device.queue(site.id, part.id, unseenCycle.id, {
      id: randomUUID(),
      kind: "inspect",
      outcome: "pass",
    }),
    true,
  );
  const queuedInspection = store.outbox()[0]?.change;
  assert.ok(queuedInspection);
  assert.equal(queuedInspection.seen_status, cachedVersion);
  await work(supervisor, order.id, "complete", { from: "in_progress" });
  const seen = await db.pool.query<{ version: number }>(versionSql, [order.id]);
  const statusVersion = seen.rows[0]?.version;
  assert.ok(statusVersion && statusVersion > cachedVersion);
  const unseen = await push(technician, queuedInspection);
  assert.ok(unseen.outcome === "late");
  assert.deepEqual(
    (
      await db.pool.query("SELECT late_reason FROM sync_conflict WHERE id=$1", [
        unseen.review_id,
      ])
    ).rows,
    [{ late_reason: "completed" }],
  );
  assert.equal(
    (
      await push(technician, {
        ...offlinePass(seenCycle.id),
        seen_status: statusVersion,
      })
    ).outcome,
    "applied",
  );
  await work(supervisor, order.id, "close", { from: "complete" });

  const replayAfterClose = await push(technician, {
    ...offline,
    change_id: randomUUID(),
  });
  assert.equal(replayAfterClose.outcome, "applied");
  const latePass = offlinePass(closedCycle.id);
  const queued = await push(technician, latePass);
  assert.ok(queued.outcome === "late", JSON.stringify(queued));
  assert.deepEqual(
    await push(technician, { ...latePass, change_id: randomUUID() }).then(
      (r) => (r.outcome === "late" ? r.review_id : r.outcome),
    ),
    queued.review_id,
  );
  const duplicate = await push(technician, offlinePass(closedCycle.id));
  assert.ok(duplicate.outcome === "refused");
  assert.equal(duplicate.detail, "inspection_under_review");
  assert.deepEqual(
    await write(manager, {
      ...release,
      id: randomUUID(),
      cycleId: closedCycle.id,
      inspectionId: latePass.record_id,
    }),
    { kind: "deny", reason: "inspection_required" },
  );
  assert.deepEqual(
    await write(technician, {
      kind: "inspect",
      outcome: "pass",
      id: latePass.record_id,
      cycleId: closedCycle.id,
    }),
    { kind: "deny", reason: "inspection_under_review" },
  );

  assert.deepEqual((await read(technician, closedCycle.id)).eligibility, {
    inspect: false,
    release: false,
  });
  const reviewList = await db.app.request(`/api/sites/${site.id}/conflicts`, {
    headers: headers(supervisor),
  });
  assert.equal(reviewList.status, 200);
  const { review } = (await reviewList.json()) as ConflictsView;
  assert.equal(
    review.find(({ row }) => row.id === queued.review_id)?.record
      ?.work_order_id,
    order.id,
  );

  function accept(recordId: string): Change {
    return {
      ...offlinePass(recordId),
      table: "sync_conflict",
      record_id: recordId,
      op: "command",
      made_offline: false,
      fields: { kind: "accept", seen: 0 },
    };
  }
  const accepted = await push(supervisor, accept(queued.review_id));
  assert.equal(accepted.outcome, "applied", JSON.stringify(accepted));
  const beforeFinal = await db.pool.query(
    "SELECT id FROM serial_spare_action WHERE id = $1",
    [latePass.record_id],
  );
  assert.equal(beforeFinal.rowCount, 0);
  clock += REVIEW_UNDO_GRACE_MS + 1;
  assert.equal(await db.sync.finalizeDue(), 1);
  assert.equal(await db.sync.finalizeDue(), 0);
  const afterFinal = await db.pool.query(
    `SELECT a.created_by, a.outcome, w.status FROM serial_spare_action a
     JOIN serial_spare_repair_cycle c ON c.id=a.cycle_id
     JOIN work_order w ON w.id=c.repair_work_order_id WHERE a.id=$1`,
    [latePass.record_id],
  );
  assert.deepEqual(afterFinal.rows, [
    { created_by: technician, outcome: "pass", status: "in_progress" },
  ]);

  assert.equal((await read(manager, closedCycle.id)).eligibility.release, true);
  const stockCount = async () => {
    const balance = await db.pool.query<{ on_hand: string }>(
      "SELECT on_hand FROM part_bin WHERE id=$1",
      [stock.id],
    );
    return Number(balance.rows[0]?.on_hand);
  };
  const beforeRelease = await stockCount();
  assert.equal(
    (
      await write(manager, {
        ...release,
        id: randomUUID(),
        cycleId: closedCycle.id,
        inspectionId: latePass.record_id,
      })
    ).kind,
    "record",
  );
  assert.equal(await stockCount(), beforeRelease + 1);

  await work(planner, servicedOrder.id, "cancel", {
    from: "approved",
    reason: "Repair replaced",
  });
  const cancelledPass = offlinePass(cancelledCycle.id);
  const cancelled = await push(technician, cancelledPass);
  assert.ok(cancelled.outcome === "late");
  assert.equal(
    (await push(supervisor, accept(cancelled.review_id))).outcome,
    "applied",
  );
  clock += REVIEW_UNDO_GRACE_MS + 1;
  assert.equal(await db.sync.finalizeDue(), 1);
  const note = await db.pool.query(
    "SELECT resolution FROM sync_conflict WHERE id=$1",
    [cancelled.review_id],
  );
  assert.deepEqual(note.rows, [{ resolution: "noted" }]);
  const cancellationDidNotRelease = await db.pool.query(
    "SELECT id FROM serial_spare_action WHERE id=$1",
    [cancelledPass.record_id],
  );
  assert.equal(cancellationDidNotRelease.rowCount, 0);

  const retired = await db.app.request(`/api/assets/${pumpAsset.id}/retire`, {
    method: "POST",
    headers: headers(db.admin),
    body: JSON.stringify({
      reason: "Pump replaced",
      children: "move_up",
      child_ids: [],
    }),
  });
  assert.equal(retired.status, 200, await retired.text());
  const retiredPass = offlinePass(retiredCycle.id);
  const retiredReview = await push(technician, retiredPass);
  assert.ok(retiredReview.outcome === "late");
  assert.deepEqual(
    (
      await db.pool.query("SELECT late_reason FROM sync_conflict WHERE id=$1", [
        retiredReview.review_id,
      ])
    ).rows,
    [{ late_reason: "retired" }],
  );
  assert.equal(
    (await push(supervisor, accept(retiredReview.review_id))).outcome,
    "applied",
  );
  clock += REVIEW_UNDO_GRACE_MS + 1;
  assert.equal(await db.sync.finalizeDue(), 1);
  assert.deepEqual(
    (
      await db.pool.query("SELECT resolution FROM sync_conflict WHERE id=$1", [
        retiredReview.review_id,
      ])
    ).rows,
    [{ resolution: "noted" }],
  );
  assert.equal(
    (await read(manager, retiredCycle.id)).eligibility.release,
    false,
  );
});
