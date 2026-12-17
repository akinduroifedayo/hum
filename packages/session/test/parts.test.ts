import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  flattenPartBins,
  parsePartDetail,
  parsePartsError,
  parsePartsList,
  parseStoreroomsList,
  partLabelRecord,
  sumPartPlacements,
} from "../src/parts.ts";

describe("parts session contract (#1102)", () => {
  it("sums A1 + A2 + B4 without double counting and keeps on_order separate", () => {
    const a1 = { bin_id: "bin-a1", on_hand: 10, reserved: 2, on_order: 0 };
    const a2 = { bin_id: "bin-a2", on_hand: 4, reserved: 1, on_order: 4 };
    const b4 = { bin_id: "bin-b4", on_hand: 6, reserved: 2, on_order: 0 };
    // Duplicate bin_id must be ignored.
    const totals = sumPartPlacements([a1, a2, b4, a1]);
    assert.deepEqual(totals, {
      on_hand: 20,
      reserved: 5,
      available: 15,
      on_order: 4,
    });
  });

  it("parses parts list, detail, storerooms, label record, and errors", () => {
    const part = {
      id: "00000000-0000-4000-8000-000000000001",
      scope: "shared",
      site_id: null,
      code: "PRT-0001",
      qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
      name: "6205-2RS Bearing",
      description: "Sealed ball bearing",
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
              id: "00000000-0000-4000-8000-000000000101",
              bin_id: "00000000-0000-4000-8000-000000000201",
              bin_name: "A1",
              storeroom_id: "00000000-0000-4000-8000-000000000010",
              storeroom_name: "Main storeroom",
              on_hand: 10,
              reserved: 2,
              available: 8,
              on_order: 0,
            },
            {
              id: "00000000-0000-4000-8000-000000000102",
              bin_id: "00000000-0000-4000-8000-000000000202",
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
              id: "00000000-0000-4000-8000-000000000103",
              bin_id: "00000000-0000-4000-8000-000000000203",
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

    const parsedList = parsePartsList({ parts: [part] });
    assert.equal(parsedList.parts.length, 1);
    const parsedDetail = parsePartDetail({ part });
    assert.equal(flattenPartBins(parsedDetail.part).length, 3);
    assert.deepEqual(sumPartPlacements(flattenPartBins(parsedDetail.part)), {
      on_hand: 20,
      reserved: 5,
      available: 15,
      on_order: 4,
    });
    assert.deepEqual(partLabelRecord(parsedDetail.part), {
      kind: "part",
      id: part.id,
      name: part.name,
      code: part.code,
    });

    const storerooms = parseStoreroomsList({
      storerooms: [
        {
          id: "00000000-0000-4000-8000-000000000010",
          site_id: "00000000-0000-4000-8000-000000000099",
          name: "Main storeroom",
          description: null,
          bins: [
            {
              id: "00000000-0000-4000-8000-000000000201",
              storeroom_id: "00000000-0000-4000-8000-000000000010",
              name: "A1",
              part_count: 1,
            },
          ],
        },
      ],
    });
    assert.equal(storerooms.storerooms[0]?.bins[0]?.name, "A1");

    assert.deepEqual(parsePartsError({ error: "already_placed" }), {
      error: "already_placed",
    });
    assert.deepEqual(
      parsePartsError({
        error: "bad_request",
        field: "name",
        problem: "required",
      }),
      { error: "bad_request", field: "name", problem: "required" },
    );
  });
});
