import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { backlogViewSettings, openingBacklogView } from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { createPmDraftsService } from "../src/pm-ai-draft.ts";
import type { createPmsService } from "../src/pms.ts";
import { sweepStockAlerts } from "../src/stock-replenishment.ts";
import type { purchasePhoneData } from "./purchase-phone-data.ts";

type Data = Awaited<ReturnType<typeof purchasePhoneData>>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;

/** Sends one change as a signed-in caller and answers its body. */
type Make = (path: string, body: unknown, method?: string) => Promise<Answer>;

/** A purchase order and a combined order, each with units held on a delivery. */
export async function heldPurchases({
  h,
  site,
  buyer,
  reviewer,
  fixture,
}: Data) {
  const { purchasing } = h;
  assert.ok(purchasing);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_vendor", fixture.first.id, {
      whole_pack_only: false,
    }),
  );
  const yes = { decision: "approve", reason: null } as const;
  const delivered = { packs: 1, looseUnits: 2, damagedUnits: 0 };
  const line = {
    part_bin_id: fixture.placement.id,
    part_vendor_id: fixture.first.id,
    units: 12,
    jobs: [{ work_order_id: fixture.job.id, units: 12 }],
  };
  async function approvedRequest() {
    const sent = await purchasing?.submit(buyer, site.id, line);
    assert.ok(sent && "request" in sent, JSON.stringify(sent));
    const { id, version } = sent.request;
    const done = await purchasing?.decideRequest(
      reviewer,
      site.id,
      id,
      version,
      yes,
    );
    assert.ok(done && "request" in done, JSON.stringify(done));
    return done.request;
  }

  const request = await approvedRequest();
  const ordered = await purchasing.createOrder(
    buyer,
    site.id,
    request.id,
    request.version,
  );
  assert.ok("request" in ordered && ordered.request.order);
  const { order } = ordered.request;
  const sent = await purchasing.dispatchFixture(
    buyer,
    site.id,
    request.id,
    order.version,
    true,
  );
  assert.ok("request" in sent, JSON.stringify(sent));
  const received = await purchasing.receiveOrder(
    buyer,
    site.id,
    order.id,
    randomUUID(),
    delivered,
    12,
  );
  assert.ok("receipt" in received, JSON.stringify(received));

  const next = await approvedRequest();
  const created = await purchasing.createAllocatedOrders(buyer, site.id, [
    [{ ...line, request_id: next.id, version: next.version }],
  ]);
  assert.ok("orders" in created && created.orders[0], JSON.stringify(created));
  const [combined] = created.orders;
  if (combined.status === "pending") {
    const decided = await purchasing.decideAllocatedOrder(
      reviewer,
      site.id,
      combined.id,
      combined.version,
      yes,
    );
    assert.ok("order" in decided, JSON.stringify(decided));
    combined.version = decided.order.version;
  }
  const dispatched = await purchasing.dispatchAllocatedFixture(
    buyer,
    site.id,
    combined.id,
    combined.version,
  );
  assert.ok("order" in dispatched, JSON.stringify(dispatched));
  const detail = await purchasing.allocatedOrderDetail(
    buyer,
    site.id,
    combined.id,
  );
  assert.ok("lines" in detail && detail.lines[0]);
  const lineId = detail.lines[0].id;
  const arrived = await purchasing.receiveAllocatedLine(
    buyer,
    site.id,
    combined.id,
    lineId,
    randomUUID(),
    delivered,
    12,
  );
  assert.ok("receipt" in arrived && arrived.receipt, JSON.stringify(arrived));
  return {
    single: {
      request_id: request.id,
      order_id: order.id,
      receipt_id: received.receipt.id,
    },
    combined: {
      request_id: combined.id,
      line_id: lineId,
      receipt_id: arrived.receipt.id,
    },
  };
}

/** Two parts at the site: one issued, removed for repair and low, one in transit. */
export async function movedStock(
  { h, site, other }: Data,
  make: Make,
  on: { asset: string; repair: string },
) {
  const root = `/api/sites/${site.id}`;
  const stock = await withActor(h.pool, h.admin, async (tx) => {
    const store = async (at: string) => {
      const room = await createRecord(tx, "storeroom", {
        site_id: at,
        name: "Press Store",
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: at,
        storeroom_id: room.id,
        name: "Press Rack",
      });
      return { room: room.id, bin: bin.id };
    };
    const seal = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: site.id,
      name: "Press Seal",
      stock_unit: "each",
      tracks_serial_spares: true,
    });
    const coupling = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: null,
      name: "Press Coupling",
      code: "PRESS-COUPLING",
      stock_unit: "each",
    });
    const fit = await createRecord(tx, "work_order", {
      site_id: site.id,
      asset_id: on.asset,
      title: "Fit the press seal",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2028-02-28T12:00:00Z",
      finish_by: "2028-03-06T12:00:00Z",
    });
    return {
      fit: fit.id,
      seal: seal.id,
      coupling: coupling.id,
      here: await store(site.id),
      there: await store(other.id),
    };
  });
  const { room, bin } = stock.here;
  const opened = await make(`${root}/parts/opening-balances`, {
    source: "person",
    rows: [
      {
        part_id: stock.seal,
        bin_id: bin,
        quantity: 1,
        unit_cost: 4,
        serial_number: "PRESS-1",
      },
      { part_id: stock.coupling, bin_id: bin, quantity: 2, unit_cost: 100 },
    ],
  });
  assert.deepEqual(
    opened.rows.map((row: Answer) => row.status),
    ["posted", "posted"],
  );
  const placed = await h.pool.query<{ id: string; part_id: string }>(
    "SELECT id, part_id FROM part_bin WHERE bin_id = $1",
    [bin],
  );
  const placement = (part: string) =>
    placed.rows.find((row) => row.part_id === part)?.id;

  const issue = randomUUID();
  await make(`${root}/part-issues`, {
    id: issue,
    part_bin_id: placement(stock.seal),
    quantity: 1,
    work_order_id: stock.fit,
    seen_on_hand: 1,
    serial_number: "PRESS-1",
  });
  const cycle = randomUUID();
  await make(`${root}/serial-spare-cycles/${cycle}/removal`, {
    original_issue_id: issue,
    repair_work_order_id: on.repair,
  });
  await make(
    `${root}/parts/${stock.seal}/storerooms/${room}/stock-targets`,
    { minimum: 1, maximum: 2, version: 0 },
    "PUT",
  );
  await sweepStockAlerts(h.appPool);
  const alert = await h.pool.query<{ id: string }>(
    "SELECT id FROM part_stock_alert WHERE site_id = $1",
    [site.id],
  );
  assert.equal(alert.rows.length, 1);

  const transfer = randomUUID();
  await make(`${root}/part-transfers`, {
    id: transfer,
    source_part_bin_id: placement(stock.coupling),
    destination_site_id: other.id,
    destination_bin_id: stock.there.bin,
    quantity: 1,
    source_on_hand: 2,
    made_at: new Date().toISOString(),
  });
  return {
    spare_part_id: stock.seal,
    issue_id: issue,
    cycle_id: cycle,
    alert_id: alert.rows[0]?.id as string,
    transfer_id: transfer,
  };
}

/** A recording on a work order, a Home default, and a PM Hum's AI drafted. */
export async function draftedRecords(
  { h, site }: Data,
  person: string,
  make: Make,
  pms: ReturnType<typeof createPmsService>,
  on: { asset: string; work_order: string; recording: Buffer },
) {
  const recording = await withActor(h.pool, person, (tx) =>
    createRecord(tx, "media", {
      id: randomUUID(),
      site_id: site.id,
      work_order_id: on.work_order,
      kind: "recording",
      mime_type: "audio/mp4",
      byte_size: on.recording.length,
      part_size: 64 * 1024,
      part_count: 1,
      duration_ms: 42_000,
      digest: mediaDigest([sha256(on.recording)]),
      peaks: JSON.stringify(Array.from({ length: 48 }, (_, i) => i / 48)),
    }),
  );
  const home = randomUUID();
  await make(
    `/api/sites/${site.id}/home-defaults/${home}`,
    {
      revision: 0,
      name: "Press start",
      summary: "The Backlog",
      audience: { level: "site" },
      widgets: [
        {
          kind: "backlog",
          name: "Backlog",
          size: "small",
          settings: backlogViewSettings(openingBacklogView),
        },
      ],
    },
    "PUT",
  );
  const cite = (quote: string) => ({
    page: null,
    quote,
    heading: null,
    why: "You wrote it.",
  });
  const drafted = await createPmDraftsService({
    pool: h.appPool,
    pms,
    pagesOf: async () => ({ problem: "busy" }),
    gateway: {
      ready: async () => true,
      send: async () => ({
        sent: true,
        status: 200,
        body: {
          fields: {
            title: { value: "Check the seal", ...cite("check the seal") },
            interval_days: { value: 30, ...cite("every month") },
          },
          checklist: [],
          parts: [],
        },
      }),
    },
  }).create(person, site.id, {
    asset_id: on.asset,
    description: "check the seal every month",
  });
  assert.ok("draft" in drafted && drafted.draft, JSON.stringify(drafted));
  return {
    media_id: recording.id,
    default_id: home,
    draft_id: drafted.draft.id,
  };
}
