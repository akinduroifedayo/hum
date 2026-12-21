import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { type ActorTx, createRecord, withActor } from "@hum/db";
import {
  type LockedBin,
  moneyMicros,
  qtyMillis,
  type StockLedger,
  stockLedger,
} from "../src/stock-ledger.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("the stock ledger posts every stock change through one locked cost book", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const keeper = await h.person("Example ledger keeper");
  const north = await h.createSite(
    "Example North Plant",
    [keeper],
    ["Manager"],
  );
  const south = await h.createSite(
    "Example South Plant",
    [keeper],
    ["Manager"],
  );

  const run = <T>(work: (ledger: StockLedger, tx: ActorTx) => Promise<T>) =>
    withActor(h.pool, h.admin, (tx) => work(stockLedger(tx), tx));
  const newPart = (name: string) =>
    run((_, tx) =>
      createRecord(tx, "part", {
        organisation_id: north.organisation_id,
        site_id: null,
        name,
        stock_unit: "each",
      }),
    );
  const shelf = (site: { id: string }, part: string, onOrder = 0) =>
    run(async (_, tx) => {
      const room = await createRecord(tx, "storeroom", {
        site_id: site.id,
        name: `Example Store ${randomUUID()}`,
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        name: "Example Shelf",
      });
      const placed = await createRecord(tx, "part_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        bin_id: bin.id,
        part_id: part,
        on_order: onOrder,
      });
      return { room: room.id, bin: bin.id, partBin: placed.id };
    });
  const opening = (
    site: { id: string; currency: string },
    part: string,
    place: { room: string; bin: string },
    quantity: bigint,
    unitCost: bigint,
  ) =>
    run((ledger) =>
      ledger.postOpeningStock(site.id, site.currency, (post) =>
        post({
          part,
          bin: place.bin,
          storeroom: place.room,
          quantity: qtyMillis(quantity),
          unitCost: moneyMicros(unitCost),
        }),
      ),
    );
  const locked = (site: string, partBin: string) =>
    run(async (ledger) => {
      const bin = await ledger.lockBin(site, partBin);
      assert.ok(bin);
      return bin;
    });
  const posting = (site: { currency: string }, quantity: bigint) => ({
    id: randomUUID(),
    currency: site.currency,
    quantity: qtyMillis(quantity),
    target: {
      work_order_id: null,
      checkpoint_id: null,
      asset_id: null,
      location_id: null,
      cost_centre: "Example line",
      reason: "Example breakdown",
    },
    pending: false,
    madeAt: new Date(),
  });
  const book = async (site: string, part: string) =>
    (
      await h.pool.query<{
        on_hand: string;
        stock_value: string;
        average_cost: string;
        variance: string;
      }>(
        `SELECT on_hand::text, stock_value::text, average_cost::text, variance::text
         FROM part_site_cost WHERE site_id = $1 AND part_id = $2`,
        [site, part],
      )
    ).rows[0];
  const onHand = async (partBin: string) =>
    (
      await h.pool.query<{ on_hand: string }>(
        "SELECT on_hand::text FROM part_bin WHERE id = $1",
        [partBin],
      )
    ).rows[0]?.on_hand;
  const holes = async (part: string) =>
    (
      await h.pool.query<{ remaining: string }>(
        "SELECT remaining::text FROM part_issue_hole WHERE part_id = $1 ORDER BY position",
        [part],
      )
    ).rows.map((row) => row.remaining);

  await t.test(
    "a transfer receipt fills issue holes oldest first at their issue price",
    async () => {
      const part = (await newPart("Example Coupling")).id;
      const from = await shelf(north, part);
      const to = await shelf(south, part);
      await opening(north, part, from, 4000n, 120_000n);
      await opening(south, part, to, 1000n, 80_000n);

      const issued = await run(async (ledger) =>
        ledger.issue(await locked(south.id, to.partBin), posting(south, 3000n)),
      );
      assert.ok("movement" in issued);
      assert.deepEqual(await holes(part), ["2.000"]);
      assert.equal((await book(south.id, part))?.stock_value, "-16.0000");

      const sent = await run(async (ledger) =>
        ledger.dispatchTransfer(await locked(north.id, from.partBin), {
          quantity: qtyMillis(3000n),
          destination: { site: south.id, partBin: to.partBin },
        }),
      );
      assert.deepEqual(sent, { value: 360_000n, hasCostBasis: true });
      assert.equal(await onHand(from.partBin), "1.000");
      assert.deepEqual(await book(north.id, part), {
        on_hand: "1.000",
        stock_value: "12.0000",
        average_cost: "12.0000",
        variance: "0.0000",
      });

      const received = await run(async (ledger) => {
        const place = await ledger.lockPlacement(south.id, to.bin, part);
        assert.ok(place);
        return ledger.receiveTransfer(place, {
          quantity: qtyMillis(3000n),
          value: moneyMicros(360_000n),
          hasCostBasis: true,
          currency: south.currency,
          source: { site: north.id, partBin: from.partBin },
        });
      });
      assert.deepEqual(received, { partBin: to.partBin });
      assert.deepEqual(await holes(part), ["0.000"]);
      assert.equal(await onHand(to.partBin), "1.000");
      // Two units settle at 8.00 and the third keeps the shipment's 12.00.
      assert.deepEqual(await book(south.id, part), {
        on_hand: "1.000",
        stock_value: "12.0000",
        average_cost: "12.0000",
        variance: "8.0000",
      });

      const tooMany = await run(async (ledger) =>
        ledger.dispatchTransfer(await locked(north.id, from.partBin), {
          quantity: qtyMillis(2000n),
          destination: { site: south.id, partBin: to.partBin },
        }),
      );
      assert.deepEqual(tooMany, { error: "balance_out_of_range" });
      assert.equal(await onHand(from.partBin), "1.000");
    },
  );

  await t.test(
    "a purchase receipt refuses holes that no longer match the book",
    async () => {
      const part = (await newPart("Example Filter")).id;
      const place = await shelf(north, part, 3);
      await opening(north, part, place, 1000n, 50_000n);
      await run(async (ledger) =>
        ledger.issue(
          await locked(north.id, place.partBin),
          posting(north, 3000n),
        ),
      );
      const before = await book(north.id, part);
      const receive = () =>
        run((ledger) =>
          ledger.receive(north.id, {
            bin: place.partBin,
            currency: north.currency,
            terms: { packSize: 1, packPrice: "6.00", outstanding: 3 },
            delivery: { packs: 3, looseUnits: 0, damagedUnits: 0 },
          }),
        );

      await run((_, tx) =>
        tx.client.query(
          "UPDATE part_site_cost SET stock_value = -9 WHERE site_id = $1 AND part_id = $2",
          [north.id, part],
        ),
      );
      assert.deepEqual(await receive(), { error: "invalid_receipt" });
      assert.deepEqual(await book(north.id, part), {
        ...before,
        stock_value: "-9.0000",
      });

      await run((_, tx) =>
        tx.client.query(
          "UPDATE part_site_cost SET stock_value = -10 WHERE site_id = $1 AND part_id = $2",
          [north.id, part],
        ),
      );
      const { receipt } = await receive();
      assert.equal(receipt?.posting?.variance, "2.0000");
      assert.deepEqual(await holes(part), ["0.000"]);
      assert.deepEqual(await book(north.id, part), {
        on_hand: "1.000",
        stock_value: "6.0000",
        average_cost: "6.0000",
        variance: "2.0000",
      });
      const bin = await locked(north.id, place.partBin);
      assert.equal(bin.onHand, 1000n);
      assert.equal(bin.onOrder, 0n);
    },
  );

  await t.test(
    "a count previews without writing, posts, then reverses exactly",
    async () => {
      const part = (await newPart("Example Seal")).id;
      const place = await shelf(north, part);
      await opening(north, part, place, 10_000n, 40_000n);
      const count = (bin: LockedBin) => ({
        id: randomUUID(),
        countedAt: new Date(),
        balanceVersion: bin.balanceVersion,
        quantity: qtyMillis(8000n),
        reason: "Example recount",
        currency: north.currency,
        approvalThreshold: null,
        movements: [],
      });
      const bin = await locked(north.id, place.partBin);
      const counted = count(bin);
      const preview = await run((ledger) =>
        ledger.adjustFromCount(bin, counted, { dryRun: true }),
      );
      assert.deepEqual(preview, {
        outcome: "adjust",
        adjustment: -2000n,
        adjustmentValue: 80_000n,
        requiresApproval: false,
        average: 40_000n,
        currency: north.currency,
      });
      assert.equal(await onHand(place.partBin), "10.000");
      const opened = await book(north.id, part);

      const posted = await run(async (ledger) =>
        ledger.adjustFromCount(await locked(north.id, place.partBin), counted),
      );
      assert.ok("count" in posted);
      assert.equal(await onHand(place.partBin), "8.000");
      assert.deepEqual(await book(north.id, part), {
        on_hand: "8.000",
        stock_value: "32.0000",
        average_cost: "4.0000",
        variance: "8.0000",
      });

      const changeId = `count-replayed:${counted.id}`;
      await run((_, tx) =>
        tx.client.query(
          `INSERT INTO sync_change (change_id, site_id, device_id, person_id,
         table_name, record_id, outcome, response, payload)
       VALUES ($1, $2, 'example-device', $3, 'part_bin_count', $4, 'late', $5::jsonb, '{}'::jsonb)`,
          [
            changeId,
            north.id,
            h.admin,
            counted.id,
            JSON.stringify(posted.reversal),
          ],
        ),
      );
      assert.equal(
        await run((ledger) =>
          ledger.reverseCountAdjustment(
            north.id,
            counted.id,
            changeId,
            "Example miscount",
          ),
        ),
        true,
      );
      assert.equal(await onHand(place.partBin), "10.000");
      assert.deepEqual(await book(north.id, part), opened);
    },
  );

  await t.test("refusals write nothing", async () => {
    const part = (await newPart("Example Bearing")).id;
    const place = await shelf(north, part);
    const batch = await opening(north, part, place, 10n ** 14n, 10_000n);
    assert.deepEqual(batch, { error: "balance_out_of_range" });
    assert.equal(await onHand(place.partBin), "0.000");
    assert.equal(await book(north.id, part), undefined);

    await opening(north, part, place, 2000n, 10_000n);
    const issue = posting(north, 1000n);
    await run(async (ledger) =>
      ledger.issue(await locked(north.id, place.partBin), issue),
    );
    const tooMuch = await run(async (ledger) =>
      ledger.returnStock(await locked(north.id, place.partBin), {
        ...posting(north, 2000n),
        issue: {
          id: issue.id,
          quantity: qtyMillis(1000n),
          returned: qtyMillis(0n),
          unitCost: moneyMicros(10_000n),
          noCost: false,
          recharged_asset_id: null,
          recharged_location_id: null,
          recharged_cost_centre: null,
        },
      }),
    );
    assert.deepEqual(tooMuch, { error: "return_quantity" });
    const huge = posting(north, 10n ** 14n + 1000n);
    const outOfRange = await run(async (ledger) =>
      ledger.issue(await locked(north.id, place.partBin), huge),
    );
    assert.deepEqual(outOfRange, { error: "bad_request" });
    const written = await h.pool.query(
      "SELECT 1 FROM part_movement WHERE part_id = $1",
      [part],
    );
    assert.equal(written.rowCount, 1);
    assert.equal(await onHand(place.partBin), "1.000");
  });
});
