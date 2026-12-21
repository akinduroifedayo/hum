import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SessionViewError } from "../src/parse.ts";
import {
  assetPartPath,
  assetPartsPath,
  assetTypePartPath,
  assetTypePartsPath,
  binCountPath,
  binCountResult,
  countQuantityValid,
  countRegister,
  dueCountBins,
  flattenPartBins,
  parseAddAssetPartAnswer,
  parseAddAssetTypePartAnswer,
  parseAssetPartsView,
  parseAssetTypePartsView,
  parsePartBinView,
  parsePartDetail,
  parsePartsError,
  parsePartsList,
  parseStoreroomsList,
  partLabelRecord,
  sumPartPlacements,
} from "../src/parts.ts";

describe("parts session contract (#1102)", () => {
  it("preserves the count flag from the existing Parts response", () => {
    const bin = {
      id: "placement-a",
      bin_id: "bin-a",
      bin_name: "A",
      storeroom_id: "room-a",
      storeroom_name: "Main",
      on_hand: 0,
      reserved: 0,
      available: 0,
      on_order: 0,
    };
    assert.equal(parsePartBinView(bin).needs_count, undefined);
    assert.equal(
      parsePartBinView({ ...bin, balance_version: 3 }).balance_version,
      3,
    );
    assert.throws(
      () => parsePartBinView({ ...bin, balance_version: -1 }),
      SessionViewError,
    );
    assert.equal(
      parsePartBinView({ ...bin, needs_count: true }).needs_count,
      true,
    );
    assert.equal(
      parsePartBinView({ ...bin, needs_count: false }).needs_count,
      false,
    );
    assert.throws(
      () => parsePartBinView({ ...bin, needs_count: "true" }),
      SessionViewError,
    );
  });

  it("checks the exact count confirmation before advancing the UI", () => {
    assert.equal(
      binCountPath("site/id", "bin/id"),
      "/api/sites/site%2Fid/part-bins/bin%2Fid/counts",
    );
    assert.equal(
      binCountResult({ id: "count", outcome: "awaiting_approval" }, "count"),
      "awaiting_approval",
    );
    assert.throws(
      () => binCountResult({ id: "other", outcome: "posted" }, "count"),
      SessionViewError,
    );
  });

  it("lists scheduled or flagged placements and excludes clear or unknown flags", () => {
    const counts = { on_hand: 0, reserved: 0, available: 0, on_order: 0 };
    const placement = (id: string, needs_count?: boolean) => ({
      id,
      bin_id: id,
      bin_name: id,
      storeroom_id: "room",
      storeroom_name: "Main",
      needs_count,
      ...counts,
    });
    const storeroom = {
      id: "room",
      name: "Main",
      totals: counts,
      bins: [
        placement("A", true),
        placement("B", false),
        placement("C"),
        {
          ...placement("D", false),
          count_schedule: {
            priority: true,
            due: true,
            due_at: "2026-12-18T12:00:00.000Z",
          },
        },
      ],
    };
    const part = parsePartDetail({
      part: {
        id: "seal",
        site_id: null,
        scope: "shared",
        code: "PRT-0001",
        name: "Seal",
        stock_unit: "each",
        qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
        description: null,
        manufacturer: null,
        manufacturer_part_number: null,
        totals: counts,
        storerooms: [storeroom],
      },
    }).part;
    const otherPart = { ...part, id: "bearing" };
    assert.deepEqual(
      dueCountBins([part, otherPart]).map(({ part, bin }) => [part.id, bin.id]),
      [
        ["seal", "A"],
        ["seal", "D"],
        ["bearing", "A"],
        ["bearing", "D"],
      ],
    );
    assert.deepEqual(dueCountBins([]), []);
    const due = dueCountBins([part]);
    const [a, d] = due;
    assert.ok(a && d);
    const shelf = (id: string, room: string, label: string) => ({
      part,
      bin: {
        ...a.bin,
        id,
        bin_name: label,
        storeroom_id: room,
        storeroom_name: room,
      },
    });
    const entries = [
      shelf("1", "Main", "A-11"),
      shelf("2", "Main", "A-2"),
      shelf("3", "Dock", "A-2"),
    ];
    const all = countRegister(entries, { query: "", room: null });
    assert.deepEqual(
      all.rows.map((r) => r.bin.id),
      ["3", "2", "1"],
    );
    assert.deepEqual(
      entries.map((r) => r.bin.id),
      ["1", "2", "3"],
    );
    const aisle = countRegister(entries, {
      query: "prt‑0001  A-2",
      room: "Main",
    });
    assert.deepEqual(
      aisle.rows.map((r) => r.bin.id),
      ["2"],
    );
    assert.equal(aisle.total, 2);
    assert.deepEqual(
      aisle.rooms.map((r) => r.count),
      [1, 1],
    );
    assert.equal(
      countRegister(entries, { room: "former-room", query: "" }).rows.length,
      0,
    );
    assert.equal(
      countRegister(due, { query: "seal", room: null }).rows.length,
      2,
    );
  });
  it("accepts an empty shelf and rejects an empty or malformed quantity", () => {
    for (const v of ["0", "0.004", "16", "12345678901.234"])
      assert.ok(countQuantityValid(v), v);
    for (const v of [
      "",
      " ",
      "01",
      "1.",
      "1e3",
      "-1",
      ".5",
      "0.0010",
      "123456789012",
    ])
      assert.ok(!countQuantityValid(v), v);
  });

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
    assert.deepEqual(parsePartsError({ error: "already_linked" }), {
      error: "already_linked",
    });
    assert.deepEqual(parsePartsError({ error: "part_not_shared" }), {
      error: "part_not_shared",
    });
    assert.deepEqual(parsePartsError({ error: "asset_retired" }), {
      error: "asset_retired",
    });
  });

  it("builds encoded asset and type fit paths (#1104)", () => {
    assert.equal(
      assetPartsPath("site/1", "asset/2"),
      "/api/sites/site%2F1/assets/asset%2F2/parts",
    );
    assert.equal(
      assetPartPath("site/1", "asset/2", "part/3"),
      "/api/sites/site%2F1/assets/asset%2F2/parts/part%2F3",
    );
    assert.equal(
      assetTypePartsPath("site/1", "type/2"),
      "/api/sites/site%2F1/asset-types/type%2F2/parts",
    );
    assert.equal(
      assetTypePartPath("site/1", "type/2", "part/3"),
      "/api/sites/site%2F1/asset-types/type%2F2/parts/part%2F3",
    );
  });

  it("parses asset and type fit views preserving sources, notes, rights, stock and server order (#1104)", () => {
    const basePart = {
      scope: "shared" as const,
      site_id: null,
      qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
      description: null,
      manufacturer: "Northstar",
      manufacturer_part_number: "NS-6204",
      stock_unit: "each",
      totals: { on_hand: 18, reserved: 3, available: 15, on_order: 2 },
      storerooms: [],
    };
    const drawing = {
      id: "00000000-0000-4000-8000-000000000501",
      title: "Seal cross-section",
      newest: {
        id: "00000000-0000-4000-8000-000000000601",
        number: 2,
        file_name: "seal-6204-v2.pdf",
        mime_type: "application/pdf",
        byte_size: 245760,
        view: "pdf" as const,
      },
      keep_on_phones: true,
      phone_availability: "kept_on_phones" as const,
      open_notes: 1,
    };

    const rawAssetView = {
      asset: {
        id: "00000000-0000-4000-8000-000000000020",
        code: "P-04",
        name: "Pump P-04",
        asset_type: {
          id: "00000000-0000-4000-8000-000000000030",
          name: "Pump",
        },
      },
      parts: [
        {
          ...basePart,
          id: "00000000-0000-4000-8000-000000000002",
          code: "PRT-0002",
          name: "Coupling insert",
          stock_unit: "kit",
          totals: { on_hand: 4, reserved: 0, available: 4, on_order: 0 },
          asset_specific: false,
          inherited_from_type: true,
          fit_sources: ["asset_type"],
          asset_part_id: null,
          asset_type_part_id: "00000000-0000-4000-8000-000000000302",
          asset_notes: null,
          asset_type_notes: "Standard pump coupling",
          document_count: 0,
          documents: [],
        },
        {
          ...basePart,
          id: "00000000-0000-4000-8000-000000000001",
          code: "PRT-0001",
          name: "Oil seal 6204",
          asset_specific: true,
          inherited_from_type: true,
          fit_sources: ["asset", "asset_type"],
          asset_part_id: "00000000-0000-4000-8000-000000000201",
          asset_type_part_id: "00000000-0000-4000-8000-000000000301",
          asset_notes: "Outboard shaft side",
          asset_type_notes: "Primary shaft seal",
          document_count: 1,
          documents: [drawing],
        },
      ],
      can_edit_asset_parts: true,
      can_edit_type_parts: false,
    };

    const parsedAsset = parseAssetPartsView(rawAssetView);
    assert.deepEqual(
      parsedAsset.parts.map((p) => p.id),
      [
        "00000000-0000-4000-8000-000000000002",
        "00000000-0000-4000-8000-000000000001",
      ],
    );
    assert.equal(parsedAsset.can_edit_asset_parts, true);
    assert.equal(parsedAsset.can_edit_type_parts, false);
    assert.deepEqual(parsedAsset.parts[1]?.fit_sources, [
      "asset",
      "asset_type",
    ]);
    assert.equal(parsedAsset.parts[1]?.asset_notes, "Outboard shaft side");
    assert.equal(parsedAsset.parts[1]?.asset_type_notes, "Primary shaft seal");
    assert.equal(parsedAsset.parts[1]?.stock_unit, "each");
    assert.equal(parsedAsset.parts[1]?.totals.available, 15);
    assert.equal(
      parsedAsset.parts[1]?.documents[0]?.phone_availability,
      "kept_on_phones",
    );

    const addedAsset = parseAddAssetPartAnswer({
      ...rawAssetView,
      asset_part_id: "00000000-0000-4000-8000-000000000201",
    });
    assert.equal(
      addedAsset.asset_part_id,
      "00000000-0000-4000-8000-000000000201",
    );

    const rawTypeView = {
      asset_type: {
        id: "00000000-0000-4000-8000-000000000030",
        name: "Pump",
      },
      parts: [
        {
          ...basePart,
          id: "00000000-0000-4000-8000-000000000001",
          code: "PRT-0001",
          name: "Oil seal 6204",
          asset_type_part_id: "00000000-0000-4000-8000-000000000301",
          notes: "Primary shaft seal",
          document_count: 1,
          documents: [{ ...drawing, open_notes: null }],
        },
      ],
      can_edit_type_parts: true,
    };
    const parsedType = parseAssetTypePartsView(rawTypeView);
    assert.equal(parsedType.can_edit_type_parts, true);
    assert.equal(parsedType.parts[0]?.notes, "Primary shaft seal");
    assert.equal(parsedType.parts[0]?.documents[0]?.open_notes, null);

    const addedType = parseAddAssetTypePartAnswer({
      ...rawTypeView,
      asset_type_part_id: "00000000-0000-4000-8000-000000000301",
    });
    assert.equal(
      addedType.asset_type_part_id,
      "00000000-0000-4000-8000-000000000301",
    );

    assert.throws(
      () =>
        parseAssetPartsView({
          ...rawAssetView,
          parts: [
            {
              ...rawAssetView.parts[0],
              fit_sources: ["ancestor"],
            },
          ],
        }),
      SessionViewError,
    );
    assert.throws(
      () => parseAddAssetPartAnswer(rawAssetView),
      SessionViewError,
    );
  });
});
