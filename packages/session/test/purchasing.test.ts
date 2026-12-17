import assert from "node:assert/strict";
import { test } from "node:test";
import {
  purchaseDemand,
  purchaseIncrease,
  purchaseLimitCovers,
  purchaseProjection,
  purchaseTerms,
} from "../src/purchasing.ts";

const sealOffer = {
  vendor_id: "example-vendor",
  pack_size: 12,
  whole_pack_only: true,
  last_price: "60.00",
  lead_time_days: 2,
};

test("reorder demand counts unavailable units once and suggests whole packs", () => {
  const stock = {
    available: 3,
    onOrder: 4,
    pending: 0,
    shortages: 0,
    minimum: 5,
    maximum: 15,
  };
  const demand = purchaseDemand(stock);
  assert.deepEqual(demand, {
    below_minimum: true,
    needed: 8,
    pending: 0,
    remaining: 8,
  });
  assert.equal(purchaseDemand({ ...stock, pending: 6 }).remaining, 2);
  assert.equal(
    purchaseDemand({ ...stock, available: 0, shortages: 2 }).remaining,
    13,
  );
  assert.equal(purchaseDemand({ ...stock, available: 5 }).below_minimum, false);
  const quote = purchaseTerms(sealOffer, demand.remaining, "2028-02-28", true);
  assert.ok(quote);
  assert.equal(quote.expected_date, "2028-03-01");
  assert.equal(quote.packs, 1);
  assert.equal(quote.stock_units, 12);
  assert.equal(quote.unit_price, "5.00");
  assert.equal(quote.total_cost, "60.00");
  assert.deepEqual(purchaseProjection(3, 4, 0, 0, 15, quote.stock_units), {
    projected_available: 19,
    excess_over_maximum: 4,
  });
  assert.equal(purchaseTerms(sealOffer, 8, "2028-02-28", false), null);
});

test("line money rounds once and remains exact past the safe integer range", () => {
  const offer = {
    ...sealOffer,
    whole_pack_only: false,
    pack_size: 3,
    last_price: "1.00",
  };
  const quote = purchaseTerms(offer, 2, "2028-02-28", false);
  assert.ok(quote);
  assert.equal(quote.unit_price, "0.3333");
  assert.equal(quote.unit_price_exact, false);
  assert.equal(quote.total_minor, "67");
  assert.equal(
    purchaseTerms(
      { ...offer, pack_size: 2, last_price: "0.01" },
      1,
      "2028-02-28",
      false,
    )?.total_minor,
    "1",
  );
  const largeOffer = { ...offer, pack_size: 1, last_price: "9999999999.99" };
  assert.equal(
    purchaseTerms(largeOffer, 99_999_999_999, "2028-02-28", false)?.total_minor,
    "99999999998900000000001",
  );
});

test("vendor, quantity and unit cost changes require a new approval", () => {
  const before = purchaseTerms(
    { ...sealOffer, pack_size: 1 },
    10,
    "2028-02-28",
    false,
  );
  assert.ok(before);
  assert.equal(
    purchaseIncrease(before, { ...before, vendor_id: "other-example-vendor" }),
    true,
  );
  assert.equal(purchaseIncrease(before, { ...before, stock_units: 11 }), true);
  assert.equal(
    purchaseIncrease(before, { ...before, total_minor: "60001" }),
    true,
  );
  assert.equal(
    purchaseIncrease(before, {
      ...before,
      stock_units: 5,
      pack_price: "61.00",
      total_minor: "30500",
    }),
    true,
  );
  assert.equal(
    purchaseIncrease(before, {
      ...before,
      stock_units: 9,
      total_minor: "54000",
      expected_date: "2028-03-05",
    }),
    false,
  );
  assert.equal(purchaseLimitCovers(true, 50_000n, "60000", "30000"), false);
  assert.equal(purchaseLimitCovers(true, 50_000n, "30000", "60000"), false);
  assert.equal(purchaseLimitCovers(true, 50_000n, "50000", "50000"), true);
  assert.equal(purchaseLimitCovers(true, null, "0"), false);
  assert.equal(purchaseLimitCovers(false, null, "60000"), true);
});

test("invalid vendor pack sizes cannot produce a purchase quote", () => {
  for (const pack_size of [0, -1, 1.5, Infinity]) {
    assert.equal(
      purchaseTerms({ ...sealOffer, pack_size }, 1, "2028-02-28", true),
      null,
    );
  }
});
