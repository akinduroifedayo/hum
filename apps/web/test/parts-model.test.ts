import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PartSummary } from "@hum/session";
import {
  initialPartsState,
  partsReducer,
  validateAddBin,
  validateAddPart,
  verifiedSiteTotals,
} from "../src/parts-model.ts";

const samplePart: PartSummary = {
  id: "00000000-0000-4000-8000-000000000001",
  scope: "shared",
  site_id: null,
  code: "PRT-0001",
  qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
  name: "6205-2RS Bearing",
  description: null,
  manufacturer: "SKF",
  manufacturer_part_number: "6205-2RS1",
  stock_unit: "each",
  totals: { on_hand: 20, reserved: 5, available: 15, on_order: 4 },
  storerooms: [
    {
      id: "00000000-0000-4000-8000-000000000010",
      name: "Main storeroom",
      totals: { on_hand: 14, reserved: 3, available: 11, on_order: 4 },
      bins: [
        {
          id: "p1",
          bin_id: "b1",
          bin_name: "A1",
          storeroom_id: "00000000-0000-4000-8000-000000000010",
          storeroom_name: "Main storeroom",
          on_hand: 10,
          reserved: 2,
          available: 8,
          on_order: 0,
        },
        {
          id: "p2",
          bin_id: "b2",
          bin_name: "A2",
          storeroom_id: "00000000-0000-4000-8000-000000000010",
          storeroom_name: "Main storeroom",
          on_hand: 4,
          reserved: 1,
          available: 3,
          on_order: 4,
        },
      ],
    },
    {
      id: "00000000-0000-4000-8000-000000000011",
      name: "Line 2 crib",
      totals: { on_hand: 6, reserved: 2, available: 4, on_order: 0 },
      bins: [
        {
          id: "p3",
          bin_id: "b3",
          bin_name: "B4",
          storeroom_id: "00000000-0000-4000-8000-000000000011",
          storeroom_name: "Line 2 crib",
          on_hand: 6,
          reserved: 2,
          available: 4,
          on_order: 0,
        },
      ],
    },
  ],
};

describe("web parts model (#1102)", () => {
  it("clears stale rows and totals on site switch and lost access", () => {
    let state = initialPartsState("site-a");
    state = partsReducer(state, {
      type: "loaded",
      siteId: "site-a",
      query: "",
      parts: [samplePart],
    });
    assert.equal(state.selectedId, samplePart.id);
    assert.equal(state.narrowDetailOpen, false);
    assert.equal(state.detail?.name, "6205-2RS Bearing");

    const picked = partsReducer(state, {
      type: "select",
      partId: samplePart.id,
    });
    assert.equal(picked.narrowDetailOpen, true);
    const back = partsReducer(picked, { type: "select", partId: null });
    assert.equal(back.narrowDetailOpen, false);

    const switched = partsReducer(state, {
      type: "site_changed",
      siteId: "site-b",
    });
    assert.equal(switched.siteId, "site-b");
    assert.equal(switched.selectedId, null);
    assert.equal(switched.detail, null);
    assert.equal(switched.load.kind, "loading");

    // Late response from site-a is ignored.
    const ignored = partsReducer(switched, {
      type: "loaded",
      siteId: "site-a",
      query: "",
      parts: [samplePart],
    });
    assert.equal(ignored.load.kind, "loading");

    // Lost access clears rows and selection immediately.
    const lost = partsReducer(state, {
      type: "access_lost",
      siteId: "site-a",
    });
    assert.equal(lost.selectedId, null);
    assert.equal(lost.detail, null);
    assert.equal(lost.load.kind, "loaded");
    if (lost.load.kind === "loaded") assert.equal(lost.load.parts.length, 0);
  });

  it("preserves query on failed read", () => {
    let state = initialPartsState("site-a");
    state = partsReducer(state, { type: "query_changed", query: "bearing" });
    state = partsReducer(state, {
      type: "failed",
      siteId: "site-a",
      query: "bearing",
      error: { error: "no_connection" },
    });
    assert.equal(state.query, "bearing");
    assert.equal(state.load.kind, "failed");
  });

  it("keeps the newer search when an older search answers last", () => {
    let state = initialPartsState("site-a");
    state = partsReducer(state, { type: "query_changed", query: "bear" });
    state = partsReducer(state, { type: "query_changed", query: "seal" });
    const seal = { ...samplePart, id: "seal", name: "Seal" };
    state = partsReducer(state, {
      type: "loaded",
      siteId: "site-a",
      query: "seal",
      parts: [seal],
    });
    const older = partsReducer(state, {
      type: "loaded",
      siteId: "site-a",
      query: "bear",
      parts: [samplePart],
    });
    assert.deepEqual(older.load, { kind: "loaded", parts: [seal] });
    assert.equal(older.selectedId, "seal");
    const olderFailed = partsReducer(state, {
      type: "failed",
      siteId: "site-a",
      query: "bear",
      error: { error: "no_connection" },
    });
    assert.deepEqual(olderFailed.load, { kind: "loaded", parts: [seal] });
  });

  it("computes site totals A1 + A2 + B4 without double counting", () => {
    assert.deepEqual(verifiedSiteTotals(samplePart), {
      on_hand: 20,
      reserved: 5,
      available: 15,
      on_order: 4,
    });
  });

  it("validates Add part and Add bin forms and focuses first invalid field", () => {
    const emptyPart = validateAddPart(
      {
        name: " ",
        stock_unit: "",
        scope: "shared",
        manufacturer: "",
        manufacturer_part_number: "",
        description: "",
      },
      { mayEditLocal: true, mayEditShared: false },
    );
    assert.equal(emptyPart.firstInvalid, "name");
    assert.ok(emptyPart.errors.name);
    assert.ok(emptyPart.errors.stock_unit);
    assert.ok(emptyPart.errors.scope);

    const emptyBin = validateAddBin({
      storeroomId: "__new__",
      newStoreroomName: "",
      binId: "__new__",
      newBinName: "",
    });
    assert.equal(emptyBin.firstInvalid, "newStoreroomName");
    assert.ok(emptyBin.errors.newStoreroomName);
    assert.ok(emptyBin.errors.newBinName);
  });
});
