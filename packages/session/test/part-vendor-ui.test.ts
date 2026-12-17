import assert from "node:assert/strict";
import test from "node:test";
import {
  applySavedVendorOffer,
  computeUnitPrice,
  type PartVendorSummary,
  sortVendorOffers,
  vendorTerms,
  vendorTermsDraft,
  vendorTermsPreview,
} from "../src/index.ts";

function offer(
  id: string,
  price: string | null,
  size: number,
  preferred = false,
): PartVendorSummary {
  return {
    id,
    site_id: "site",
    part_id: "part",
    vendor_id: id,
    vendor_name: id,
    vendor_scope: "local",
    vendor_site_id: "site",
    vendor_part_number: null,
    is_preferred: preferred,
    pack_size: size,
    pack_unit: "box",
    whole_pack_only: true,
    currency: "USD",
    last_price: price,
    lead_time_days: null,
    expected_arrival_date: null,
    ...computeUnitPrice(price, size),
  };
}

test("pack edits preserve zero and preview full returned precision", () => {
  const draft = {
    ...vendorTermsDraft(),
    last_price: "60",
    pack_size: "12",
    lead_time_days: "0",
  };
  assert.deepEqual(vendorTermsPreview(draft), {
    unit_price: "5.00",
    unit_price_exact: true,
  });
  assert.equal(vendorTerms(draft).value?.lead_time_days, 0);
  assert.equal(
    vendorTerms({ ...draft, last_price: "0" }).value?.last_price,
    "0.00",
  );
  assert.equal(vendorTerms({ ...draft, pack_size: "0" }).field, "pack_size");
  assert.deepEqual(
    vendorTermsPreview({ ...draft, last_price: "1.00", pack_size: "3" }),
    {
      unit_price: "0.3333",
      unit_price_exact: false,
    },
  );
});

test("exact unit price orders offers and a confirmed preference keeps that order", () => {
  const north = offer("North", "60.00", 12, true);
  const river = offer("River", "36.00", 6);
  const unknown = offer("Unknown", null, 1);
  const free = offer("Free", "0.00", 1);
  const sorted = sortVendorOffers([river, unknown, north, free]);
  assert.deepEqual(
    sorted.map(({ id }) => id),
    ["Free", "North", "River", "Unknown"],
  );
  const confirmed = applySavedVendorOffer(sorted, {
    ...river,
    is_preferred: true,
  });
  assert.deepEqual(
    confirmed.map(({ id }) => id),
    sorted.map(({ id }) => id),
  );
  assert.deepEqual(
    confirmed.filter((row) => row.is_preferred).map(({ id }) => id),
    ["River"],
  );
  assert.equal(north.is_preferred, true);
});
