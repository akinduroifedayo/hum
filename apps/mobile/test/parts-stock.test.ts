import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PartSummary } from "@hum/session";
import {
  filterOfflineParts,
  initialStockState,
  metricsColumnsFor,
  stockReducer,
  validateMobileAddPart,
  verifiedStockTotals,
} from "../src/parts/model.ts";

const samplePart: PartSummary = {
  id: "00000000-0000-4000-8000-000000000001",
  scope: "shared",
  site_id: null,
  code: "PRT-0001",
  qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
  name: "6205-2RS Bearing",
  description: null,
  manufacturer: null,
  manufacturer_part_number: null,
  stock_unit: "each",
  totals: { on_hand: 20, reserved: 5, available: 15, on_order: 4 },
  storerooms: [
    {
      id: "sr-1",
      name: "Main",
      totals: { on_hand: 14, reserved: 3, available: 11, on_order: 4 },
      bins: [
        {
          id: "p1",
          bin_id: "b1",
          bin_name: "A1",
          storeroom_id: "sr-1",
          storeroom_name: "Main",
          on_hand: 10,
          reserved: 2,
          available: 8,
          on_order: 0,
        },
        {
          id: "p2",
          bin_id: "b2",
          bin_name: "A2",
          storeroom_id: "sr-1",
          storeroom_name: "Main",
          on_hand: 4,
          reserved: 1,
          available: 3,
          on_order: 4,
        },
      ],
    },
    {
      id: "sr-2",
      name: "Crib",
      totals: { on_hand: 6, reserved: 2, available: 4, on_order: 0 },
      bins: [
        {
          id: "p3",
          bin_id: "b3",
          bin_name: "B4",
          storeroom_id: "sr-2",
          storeroom_name: "Crib",
          on_hand: 6,
          reserved: 2,
          available: 4,
          on_order: 0,
        },
      ],
    },
  ],
};

describe("mobile stock model (#1102)", () => {
  it("preserves query and scrollY when pushing and closing a full record", () => {
    let state = initialStockState("site-a");
    state = stockReducer(state, { type: "query_changed", query: "bearing" });
    state = stockReducer(state, { type: "scroll_saved", scrollY: 240 });
    state = stockReducer(state, {
      type: "loaded",
      siteId: "site-a",
      query: "bearing",
      parts: [samplePart],
      offline: false,
    });
    state = stockReducer(state, { type: "open", partId: samplePart.id });
    assert.equal(state.openPart?.id, samplePart.id);

    const back = stockReducer(state, { type: "close" });
    assert.equal(back.openPartId, null);
    assert.equal(back.query, "bearing");
    assert.equal(back.scrollY, 240);
  });

  it("clears stale rows on site switch and lost access", () => {
    let state = initialStockState("site-a");
    state = stockReducer(state, {
      type: "loaded",
      siteId: "site-a",
      query: "",
      parts: [samplePart],
      offline: false,
    });
    const switched = stockReducer(state, {
      type: "site_changed",
      siteId: "site-b",
    });
    assert.equal(switched.siteId, "site-b");
    assert.equal(switched.openPart, null);
    assert.equal(switched.load.kind, "loading");

    const lost = stockReducer(state, { type: "access_lost", siteId: "site-a" });
    assert.equal(lost.load.kind, "loaded");
    if (lost.load.kind === "loaded") assert.equal(lost.load.parts.length, 0);
  });

  it("switches 4 metrics to 2 pairs then 1 column before crowding", () => {
    assert.equal(metricsColumnsFor(500, 1), 4);
    assert.equal(metricsColumnsFor(390, 1), 2);
    assert.equal(metricsColumnsFor(390, 2), 1);
  });

  it("filters offline cached parts and computes totals without double counting", () => {
    assert.equal(filterOfflineParts([samplePart], "bearing").length, 1);
    assert.equal(filterOfflineParts([samplePart], "seal").length, 0);
    assert.deepEqual(verifiedStockTotals(samplePart), {
      on_hand: 20,
      reserved: 5,
      available: 15,
      on_order: 4,
    });
  });

  it("validates Add part permissions", () => {
    const res = validateMobileAddPart(
      { name: "Seal", stock_unit: "each", scope: "shared" },
      { mayEditLocal: true, mayEditShared: false },
    );
    assert.equal(res.firstInvalid, "scope");
  });
});
