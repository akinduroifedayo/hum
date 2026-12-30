import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { can } from "@hum/session";
import {
  createPurchasingService,
  type PurchasingPolicy,
  signedInPurchasing,
} from "../../src/purchasing.ts";
import { sweepStockAlerts } from "../../src/stock-replenishment.ts";
import { done, type InventoryPlant } from "./inventory-plant.ts";

type Purchasing = ReturnType<typeof createPurchasingService>;
type RequestInput = Parameters<Purchasing["submit"]>[2];
type Delivery = Parameters<Purchasing["receiveOrder"]>[4];

const APPROVE = { decision: "approve", reason: null } as const;

/**
 * Signed-in purchasing as Hum serves it. Hum has no supplier transport yet, so
 * a Storekeeper's dispatch goes through the service's own fixture switch.
 */
const policy: PurchasingPolicy = {
  ...signedInPurchasing,
  authorize: (actor, action, subject) =>
    action === "dispatch_fixture"
      ? actor.held.site.some((role) => can(role, "recordPurchaseDispatch"))
        ? {}
        : null
      : signedInPurchasing.authorize(actor, action, subject),
};

/** Vendors and their offers, then every state a request, order and delivery can rest in. */
export async function seedPurchases(plant: InventoryPlant) {
  const { h, svc, people, main, parts, bins, jobs, stores } = plant;
  const { keeper, manager, deputy } = people;
  const buying = createPurchasingService({
    pool: h.appPool,
    policy,
    fixtureDispatch: true,
  });

  done(
    await buying.configureApproval(people.admin, main, 0, "EUR", {
      escalation_person_id: deputy,
      limits: {
        [manager]: { request: "500000", order: "500000" },
        [deputy]: { request: "2000000", order: "2000000" },
      },
    }),
  );
  const target = async (part: string, minimum: number, maximum: number) =>
    done(
      await svc.parts.updateStockTargets(keeper, main, part, stores.main.room, {
        minimum,
        maximum,
        version: 0,
      }),
    );
  await target(parts.bearing, 30, 60);
  await target(parts.seal, 8, 90);
  await sweepStockAlerts(h.appPool);

  const { vendor: tidewater } = done(
    await svc.vendors.createVendor(h.admin, main, {
      scope: "shared",
      name: "IP Tidewater Bearings",
      contact_name: "Sales desk",
      contact_email: "sales@tidewater.example",
    }),
  );
  const { vendor: copperline } = done(
    await svc.vendors.createVendor(keeper, main, {
      scope: "local",
      name: "IP Copperline Seals",
      notes: "Closed on Fridays",
    }),
  );
  const offer = async (
    part: string,
    vendor_id: string,
    pack_size: number,
    last_price: string,
    is_preferred = true,
  ) =>
    done(
      await svc.vendors.linkPartVendor(keeper, main, part, {
        vendor_id,
        pack_size,
        last_price,
        is_preferred,
        lead_time_days: 3,
        whole_pack_only: false,
      }),
    ).part_vendor.id;
  const offers = {
    bearing: await offer(parts.bearing, tidewater.id, 10, "38.50"),
    seal: await offer(parts.seal, copperline.id, 6, "78.00"),
    sealElsewhere: await offer(parts.seal, tidewater.id, 6, "84.00", false),
    coupling: await offer(parts.coupling, tidewater.id, 1, "145.00"),
    rewind: await offer(parts.rewind, tidewater.id, 1, "620.00"),
  };

  const stock = (units: number): RequestInput => ({
    part_bin_id: bins.seal,
    part_vendor_id: offers.seal,
    units,
    jobs: [{ work_order_id: jobs.kit, units: 1 }],
  });
  const direct = (
    line_kind: "item" | "service",
    part_id: string,
    part_vendor_id: string,
  ): RequestInput => ({
    part_bin_id: null,
    destination: { line_kind, part_id, work_order_id: jobs.overhaul },
    part_vendor_id,
    units: 1,
    jobs: [],
  });
  const service = () => direct("service", parts.rewind, offers.rewind);

  const ask = async (input: RequestInput) =>
    done(
      await buying.submit(keeper, main, {
        ...input,
        operation_id: randomUUID(),
      }),
    ).request;
  const approved = async (input: RequestInput) => {
    const { id, version } = await ask(input);
    return done(await buying.decideRequest(manager, main, id, version, APPROVE))
      .request;
  };
  const ordered = async (input: RequestInput) => {
    const { id, version } = await approved(input);
    const { request } = done(
      await buying.createOrder(keeper, main, id, version),
    );
    assert.equal(request.order?.status, "approved");
    return { request: id, ...request.order };
  };
  /** An order raised to more units, which sends it back for approval. */
  const raised = async () => {
    const order = await ordered(stock(6));
    const { request } = done(
      await buying.editOrder(keeper, main, order.request, order.version, {
        units: 12,
      }),
    );
    assert.equal(request.order?.status, "pending");
    return { request: order.request, version: request.order.version };
  };
  const dispatched = async (input: RequestInput) => {
    const order = await ordered(input);
    done(
      await buying.dispatchFixture(
        keeper,
        main,
        order.request,
        order.version,
        true,
      ),
    );
    return order.id;
  };
  const receive = async (order: string, delivery: Delivery, due: number) =>
    done(
      await buying.receiveOrder(
        keeper,
        main,
        order,
        randomUUID(),
        delivery,
        due,
      ),
    ).receipt.id;

  await ask({
    part_bin_id: bins.bearing,
    part_vendor_id: offers.bearing,
    units: 30,
    jobs: [{ work_order_id: jobs.repair, units: 30 }],
  });
  const refused = await ask(direct("item", parts.coupling, offers.coupling));
  done(
    await buying.decideRequest(manager, main, refused.id, refused.version, {
      decision: "reject",
      reason: "The old coupling is within tolerance",
    }),
  );
  await approved(stock(6));

  await raised();
  const tooMany = await raised();
  done(
    await buying.decideOrder(manager, main, tooMany.request, tooMany.version, {
      decision: "reject",
      reason: "Six are enough this quarter",
    }),
  );
  const agreed = await raised();
  done(
    await buying.decideOrder(
      manager,
      main,
      agreed.request,
      agreed.version,
      APPROVE,
    ),
  );

  // Part delivered and still due, then part delivered and the rest given up.
  await receive(
    await dispatched(stock(18)),
    { packs: 1, looseUnits: 0, damagedUnits: 1 },
    18,
  );
  const short = await dispatched(stock(12));
  await receive(short, { packs: 1, looseUnits: 0, damagedUnits: 0 }, 12);
  done(
    await buying.closeUnavailableBalance(keeper, main, short, null, {
      operation: randomUUID(),
      due: 6,
      reason: "Supplier can't send the second pack",
    }),
  );
  await receive(
    await dispatched(direct("item", parts.coupling, offers.coupling)),
    { packs: 1, looseUnits: 0, damagedUnits: 0 },
    1,
  );
  const visit = await dispatched(service());
  done(
    await buying.saveServiceDate(keeper, main, visit, null, {
      vendor_date: "2027-02-03",
      version: 0,
    }),
  );

  /** One kit more than ordered, held apart from stock. */
  const overDelivered = async () => {
    const order = await dispatched(stock(6));
    const receipt = await receive(
      order,
      { packs: 1, looseUnits: 1, damagedUnits: 0 },
      6,
    );
    return { order, receipt };
  };
  for (const status of [
    "pending",
    "approved",
    "rejected",
    "accepted",
  ] as const) {
    const { order, receipt } = await overDelivered();
    const amend = async (
      person: string,
      input: Parameters<Purchasing["heldAmendment"]>[5],
    ) =>
      done(
        await buying.heldAmendment(person, main, order, null, receipt, input),
      );
    const terms = await amend(keeper, { action: "preview" });
    assert.ok("preview" in terms && terms.preview);
    const proposed = await amend(keeper, {
      action: "propose",
      operation: randomUUID(),
      orderTotal: terms.preview.order_total_minor,
      requestTotal: terms.preview.request_total_minor,
    });
    assert.ok("amendment" in proposed && proposed.amendment);
    if (status === "pending") continue;
    const decided = await amend(manager, {
      action: "decide",
      version: proposed.amendment.version,
      decision:
        status === "rejected"
          ? { decision: "reject", reason: "Send the extra kit back" }
          : APPROVE,
    });
    assert.ok("amendment" in decided && decided.amendment);
    if (status === "accepted")
      await amend(keeper, {
        action: "accept",
        version: decided.amendment.version,
        operation: randomUUID(),
      });
  }
  const extra = await overDelivered();
  done(
    await buying.recordSupplierReturn(keeper, main, extra.order, null, {
      operation: randomUUID(),
      receipt: extra.receipt,
      units: 1,
    }),
  );

  type Line = Parameters<
    Purchasing["createAllocatedOrders"]
  >[2][number][number];
  const line = async (
    input: RequestInput,
    part_vendor_id = input.part_vendor_id,
  ): Promise<Line> => {
    const { id, version } = await approved(input);
    return {
      request_id: id,
      version,
      part_vendor_id,
      units: input.units,
      jobs: input.destination
        ? [{ work_order_id: input.destination.work_order_id, units: 1 }]
        : input.jobs,
    };
  };
  const combine = async (
    lines: readonly Line[],
    status: "pending" | "approved",
  ) => {
    const { orders } = done(
      await buying.createAllocatedOrders(keeper, main, [lines]),
    );
    assert.equal(orders[0]?.status, status);
    return orders[0];
  };
  // Another vendor's higher price needs a new decision.
  const dearer = () => line(stock(6), offers.sealElsewhere);
  await combine([await dearer()], "pending");
  const declined = await combine([await dearer()], "pending");
  done(
    await buying.decideAllocatedOrder(
      manager,
      main,
      declined.id,
      declined.version,
      { decision: "reject", reason: "Stay with the usual vendor" },
    ),
  );
  await combine([await line(stock(6))], "approved");

  const joint = await combine(
    [await dearer(), await line(service())],
    "pending",
  );
  const cleared = done(
    await buying.decideAllocatedOrder(
      manager,
      main,
      joint.id,
      joint.version,
      APPROVE,
    ),
  ).order;
  done(
    await buying.dispatchAllocatedFixture(
      keeper,
      main,
      cleared.id,
      cleared.version,
    ),
  );
  const { rows: allocations } = await h.pool.query<{
    id: string;
    line_kind: string;
  }>(
    `SELECT a.id, q.line_kind FROM purchase_order_allocation a
     JOIN purchase_request q ON q.id = a.request_id WHERE a.order_id = $1`,
    [joint.id],
  );
  const allocation = (kind: string) => {
    const found = allocations.find(({ line_kind }) => line_kind === kind);
    assert.ok(found);
    return found.id;
  };
  done(
    await buying.receiveAllocatedLine(
      keeper,
      main,
      joint.id,
      allocation("stock"),
      randomUUID(),
      { packs: 0, looseUnits: 4, damagedUnits: 0 },
      6,
    ),
  );
  done(
    await buying.closeUnavailableBalance(
      keeper,
      main,
      joint.id,
      allocation("stock"),
      { operation: randomUUID(), due: 2, reason: "Kit line discontinued" },
    ),
  );
  done(
    await buying.saveServiceDate(
      keeper,
      main,
      joint.id,
      allocation("service"),
      { vendor_date: "2027-02-10", version: 0 },
    ),
  );

  // The deliveries lift the seal kits back over their minimum.
  await sweepStockAlerts(h.appPool);
}
