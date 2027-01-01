import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Change } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../../src/undo-time.ts";
import { services } from "../sync-harness.ts";
import { done, type InventoryPlant } from "./inventory-plant.ts";

const MINUTE = 60_000;

export async function seedStock(plant: InventoryPlant) {
  await openStock(plant);
  await seedKits(plant);
  await seedCounts(plant);
  await seedLateIssues(plant);
  const failSpare = await seedSerialSpares(plant);
  await seedTransfers(plant);
  // Hum tells the lead of a job that was counting on this spare.
  const { bins, jobs } = plant;
  await reserveFor(plant, jobs.alignment, bins.cartridge, 5);
  await failSpare();
}

async function open(
  { svc, people, main, stores }: InventoryPlant,
  part_id: string,
  quantity: number,
  unit_cost: number,
  serial_number?: string,
) {
  const { rows } = done(
    await svc.openingBalances.postBatch(people.keeper, main, {
      source: "person",
      rows: [
        {
          part_id,
          bin_id: stores.main.bin,
          quantity,
          unit_cost,
          note: "Counted before go-live",
          ...(serial_number && { serial_number }),
        },
      ],
    }),
  );
  assert.equal(rows[0]?.status, "posted", JSON.stringify(rows));
}

async function issue(
  { svc, people, main }: InventoryPlant,
  bin: string,
  quantity: number,
  to: {
    order?: string;
    asset?: string;
    centre?: string;
    reason?: string;
    serialNumber?: string;
  },
) {
  const { order = null, asset = null, centre = null, reason = null } = to;
  const posted = done(
    await svc.partMovements.write(people.tech, main, {
      kind: "issue",
      id: randomUUID(),
      bin,
      order,
      checkpoint: null,
      asset,
      centre,
      reason,
      quantity: quantity * 1000,
      seen: null,
      ...(to.serialNumber && { serialNumber: to.serialNumber }),
    }),
  );
  return posted.issue.id;
}

async function giveBack(
  { svc, people, main }: InventoryPlant,
  issueId: string,
  quantity: number,
) {
  done(
    await svc.partMovements.write(people.tech, main, {
      kind: "return",
      id: randomUUID(),
      issue: issueId,
      quantity: quantity * 1000,
      seen: null,
    }),
  );
}

async function balance({ h }: InventoryPlant, bin: string) {
  const { rows } = await h.pool.query<{ on_hand: string; version: number }>(
    `SELECT on_hand, coalesce((field_versions ->> 'on_hand')::int, 0) AS version
     FROM part_bin WHERE id = $1`,
    [bin],
  );
  assert.ok(rows[0]);
  return { onHand: Number(rows[0].on_hand), version: rows[0].version };
}

async function openStock(plant: InventoryPlant) {
  const { parts, bins, pump } = plant;
  await open(plant, parts.bearing, 20, 4.1);
  await open(plant, parts.seal, 6, 12.5);
  await open(plant, parts.belt, 10, 9);
  await open(plant, parts.grease, 2.5, 7.8);

  // The first over-issue is covered by later stock at another price; the
  // second still waits for its cost.
  await issue(plant, bins.grease, 3, {
    centre: "Lubrication round",
    reason: "Weekly round",
  });
  await open(plant, parts.grease, 5, 8.2);
  await issue(plant, bins.grease, 5, {
    asset: pump,
    reason: "Repacked both bearings",
  });
}

async function reserveFor(
  { svc, people }: InventoryPlant,
  order: string,
  part_bin_id: string,
  quantity: number,
) {
  const reservation_id = randomUUID();
  done(
    await svc.workOrders.changePartReservations(people.planner, order, {
      kind: "reserve_part",
      reservation_id,
      part_bin_id,
      quantity,
    }),
  );
  return reservation_id;
}

async function seedKits(plant: InventoryPlant) {
  const { svc, people, bins, jobs } = plant;
  const reserve = (order: string, bin: string, quantity: number) =>
    reserveFor(plant, order, bin, quantity);
  const pick = async (
    order: string,
    reservation_id: string,
    quantity: number,
  ) =>
    done(
      await svc.workOrders.changePartKit(people.keeper, order, {
        kind: "pick_part_reservation",
        pick_id: randomUUID(),
        reservation_id,
        quantity,
        staging_spot: "Kit shelf 2",
      }),
    );

  const held = await reserve(jobs.overhaul, bins.bearing, 6);
  await pick(jobs.overhaul, held, 3);
  const move = {
    kind: "move_part_reservation",
    reservation_id: randomUUID(),
    source_id: held,
    destination_work_order_id: jobs.alignment,
    quantity: 2,
  } as const;
  const review = done(
    await svc.workOrders.changePartReservations(
      people.planner,
      jobs.overhaul,
      move,
      true,
    ),
  );
  assert.ok(review.review_token);
  done(
    await svc.workOrders.changePartReservations(people.planner, jobs.overhaul, {
      ...move,
      review_token: review.review_token,
    }),
  );
  const fitted = await issue(plant, bins.bearing, 2, { order: jobs.overhaul });
  await giveBack(plant, fitted, 1);
  const short = await reserve(jobs.repair, bins.bearing, 40);
  // The repair already waits for bearings, so one the alignment holds goes to it.
  const fill = {
    fill_id: randomUUID(),
    source_id: move.reservation_id,
    demand_id: short,
    quantity: 1,
  };
  const seen = done(
    await svc.workOrders.fillPartShortage(
      people.planner,
      jobs.repair,
      fill,
      true,
    ),
  );
  assert.ok(seen.review_token);
  done(
    await svc.workOrders.fillPartShortage(people.planner, jobs.repair, {
      ...fill,
      review_token: seen.review_token,
    }),
  );

  await pick(jobs.kit, await reserve(jobs.kit, bins.seal, 1), 1);
  done(
    await svc.workOrders.changePartKit(people.keeper, jobs.kit, {
      kind: "mark_part_kit_ready",
    }),
  );
}

/** A supervisor's decision whose Undo time is already over. */
async function settle(
  { h, people, main }: InventoryPlant,
  review: string,
  fields: Change["fields"],
) {
  const at = Date.now() - REVIEW_UNDO_GRACE_MS - MINUTE;
  const { sync } = services(h.appPool, undefined, undefined, () => at);
  const [receipt] = await sync.push(
    { ...(await h.signIn(people.supervisor)), client: "phone" },
    [
      {
        change_id: randomUUID(),
        site_id: main,
        table: "sync_conflict",
        record_id: review,
        op: "command",
        made_at: new Date(at).toISOString(),
        made_offline: false,
        base: {},
        fields,
      },
    ],
  );
  assert.equal(receipt?.outcome, "applied", JSON.stringify(receipt));
  await h.sync.finalizeDue();
}

/** One belt a technician's phone recorded offline and sends now. */
async function takeBeltOffline(
  { h, people, main, bins }: InventoryPlant,
  madeAt: Date,
  target: Change["fields"],
) {
  const { token } = await h.signIn(people.tech);
  const { receipts } = await h.httpTransport(token).push({
    changes: [
      {
        change_id: randomUUID(),
        record_id: randomUUID(),
        site_id: main,
        table: "part_movement",
        op: "create",
        made_at: madeAt.toISOString(),
        made_offline: true,
        base: {},
        fields: { part_bin_id: bins.belt, quantity: 1, ...target },
      },
    ],
  });
  const [receipt] = receipts;
  assert.ok(receipt);
  return receipt;
}

async function seedCounts(plant: InventoryPlant) {
  const { h, svc, people, main, bins, jobs } = plant;
  const start = Date.now();
  const ago = (minutes: number) => new Date(start - minutes * MINUTE);
  const deviceId = randomUUID();
  const count = async (
    countedAt: Date,
    balanceVersion: number,
    quantity: number,
    reason: string,
  ) => {
    const id = randomUUID();
    const result = done(
      await svc.parts.submitBinCount(
        people.tech,
        main,
        {
          id,
          bin: bins.belt,
          countedAt,
          balanceVersion,
          quantity: BigInt(quantity * 1000),
          reason,
        },
        deviceId,
      ),
    );
    return { id, outcome: "outcome" in result ? result.outcome : null };
  };
  const takenOffline = async (madeAt: Date, reason: string) => {
    const receipt = await takeBeltOffline(plant, madeAt, {
      cost_centre: "Conveyors",
      reason,
    });
    assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  };

  const opened = await balance(plant, bins.belt);
  const first = await count(ago(60), opened.version, 9, "One belt perished");
  assert.equal(first.outcome, "posted");

  // This count reaches Hum after a later issue, so a supervisor checks it.
  const counted = await balance(plant, bins.belt);
  await takenOffline(ago(10), "Belt changed on the night shift");
  const late = await count(ago(30), counted.version, 7, "Counted at handover");
  assert.equal(late.outcome, "posted");
  const { rows } = await h.pool.query<{ id: string }>(
    `SELECT id FROM sync_conflict
     WHERE site_id = $1 AND record_id = $2 AND late_reason = 'count_replayed'`,
    [main, late.id],
  );
  assert.ok(rows[0]);
  await settle(plant, rows[0].id, {
    kind: "reject",
    reason: "Belts on the trolley were missed",
  });
  assert.equal((await balance(plant, bins.belt)).onHand, 8);

  // An issue made before the first count is already in what it counted.
  await takenOffline(ago(70), "Taken before the count");
  assert.equal((await balance(plant, bins.belt)).onHand, 8);

  done(await svc.parts.setCountApprovalThreshold(people.admin, main, "20"));
  const waiting = await count(
    new Date(),
    (await balance(plant, bins.belt)).version,
    3,
    "Shelf looks short",
  );
  assert.equal(waiting.outcome, "awaiting_approval");

  const { guest } = done(
    await svc.people.inviteGuest(people.planner, main, {
      name: "IP Stocktake Contractor",
      email: "ip.stocktake@example.test",
      ends_on: "2099-12-31",
    }),
  );
  done(
    await svc.workOrders.update(people.planner, jobs.alignment, {
      assignee_ids: [guest.id],
    }),
  );
  const assign = async (bin_id: string) =>
    done(
      await svc.workOrders.changeBinCountAssignment(
        people.supervisor,
        jobs.alignment,
        { kind: "assign", guest_id: guest.id, bin_id },
      ),
    );
  const { id: assignment_id } = await assign(bins.grease);
  done(
    await svc.workOrders.changeBinCountAssignment(
      people.supervisor,
      jobs.alignment,
      { kind: "revoke", assignment_id },
    ),
  );
  await assign(bins.bearing);

  // Taken within minutes of a count, so a supervisor says which came first.
  await takenOffline(ago(58), "Taken around the first count");
  // Drawn for a round that didn't happen.
  const unused = await issue(plant, bins.belt, 1, {
    centre: "Conveyors",
    reason: "Spare for the round",
  });
  await giveBack(plant, unused, 1);
}

/** Belts taken offline for a job cancelled meanwhile: one is recharged, one still waits. */
async function seedLateIssues(plant: InventoryPlant) {
  const { svc, people, jobs } = plant;
  done(
    await svc.workOrders.command(people.planner, jobs.cancelled, {
      kind: "cancel",
      from: "approved",
      reason: "Belt still has life in it",
    }),
  );
  const takeBelt = async () => {
    const receipt = await takeBeltOffline(plant, new Date(), {
      work_order_id: jobs.cancelled,
    });
    assert.ok(receipt.outcome === "late", JSON.stringify(receipt));
    return receipt.review_id;
  };
  await settle(plant, await takeBelt(), {
    kind: "reject",
    reason: "Charge it to the conveyor round",
    recharge: { cost_centre: "Conveyors" },
  });
  await takeBelt();
}

async function seedSerialSpares(plant: InventoryPlant) {
  const { svc, people, main, parts, bins, jobs } = plant;
  const serials = ["SC-01", "SC-02", "SC-03", "SC-04", "SC-05"];
  for (const serial of serials)
    await open(plant, parts.cartridge, 1, 310, serial);

  const fit = (serialNumber: string) =>
    issue(plant, bins.cartridge, 1, { order: jobs.overhaul, serialNumber });
  const remove = async (issueId: string) =>
    done(
      await svc.serialSpareInspection.remove(
        people.tech,
        main,
        randomUUID(),
        issueId,
        jobs.repair,
      ),
    ).id;
  const act = async (
    person: string,
    command: Parameters<typeof svc.serialSpareInspection.submit>[2],
  ) => {
    const result = await svc.serialSpareInspection.submit(
      person,
      main,
      command,
    );
    assert.equal(result.kind, "record", JSON.stringify(result));
    return command.id;
  };
  const inspect = (cycleId: string, outcome: "pass" | "fail") =>
    act(people.tech, { kind: "inspect", id: randomUUID(), cycleId, outcome });

  // SC-01 is repaired, released, fitted again and comes out a second time.
  const repaired = await remove(await fit("SC-01"));
  const cost = randomUUID();
  done(
    await svc.labour.addOtherCost(people.planner, jobs.repair, {
      id: cost,
      description: "Lapped seal faces",
      amount: "40.00",
      category_key: "other",
      receipt_media_id: null,
    }),
  );
  done(
    await svc.serialSpareInspection.linkCost(
      people.planner,
      main,
      repaired,
      cost,
    ),
  );
  await act(people.keeper, {
    kind: "release",
    id: randomUUID(),
    cycleId: repaired,
    inspectionId: await inspect(repaired, "pass"),
  });
  await remove(await fit("SC-01"));

  const doubtful = await remove(await fit("SC-02"));
  await inspect(await remove(await fit("SC-03")), "pass");
  return () => inspect(doubtful, "fail");
}

async function seedTransfers(plant: InventoryPlant) {
  const { svc, people, main, depot, stores, bins } = plant;
  const send = async (source: string, units: number, serials?: string[]) => {
    const id = randomUUID();
    done(
      await svc.partTransfers.move(
        people.keeper,
        main,
        id,
        randomUUID(),
        {
          kind: "dispatch_part_transfer",
          source,
          destination: depot,
          bin: stores.depot.bin,
          units,
          expected: (await balance(plant, source)).onHand,
          ...(serials && { serials }),
        },
        null,
      ),
    );
    return id;
  };
  const rate = async (id: string) =>
    done(await svc.partTransfers.rate(people.manager, depot, id, 85_000_000n));

  const received = await send(bins.bearing, 3);
  await rate(received);
  done(
    await svc.partTransfers.move(
      people.keeper,
      depot,
      received,
      randomUUID(),
      { kind: "receive_part_transfer", expected: 0 },
      null,
    ),
  );
  await rate(await send(bins.bearing, 2));
  await send(bins.cartridge, 1, ["SC-05"]);
}
