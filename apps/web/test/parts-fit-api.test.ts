import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  AddAssetPartAnswer,
  AddAssetTypePartAnswer,
  AssetPartsView,
  AssetTypePartsView,
} from "@hum/session";
import { createPartsApi } from "../src/parts-api.ts";

const SITE_ID = "00000000-0000-4000-8000-000000000010";
const ASSET_ID = "00000000-0000-4000-8000-000000000020";
const TYPE_ID = "00000000-0000-4000-8000-000000000030";
const PART_A = "00000000-0000-4000-8000-000000000101";
const PART_B = "00000000-0000-4000-8000-000000000102";

const assetView: AssetPartsView = {
  asset: {
    id: ASSET_ID,
    code: "P-04",
    name: "Pump P-04",
    asset_type: { id: TYPE_ID, name: "Pump" },
  },
  parts: [
    {
      id: PART_B,
      scope: "shared",
      site_id: null,
      code: "PRT-0002",
      qr_token: "pBBBBBBBBBBBBBBBBBBBBBB",
      name: "Coupling insert",
      description: null,
      manufacturer: "Northstar",
      manufacturer_part_number: "NS-CI-9",
      stock_unit: "kit",
      totals: { on_hand: 4, reserved: 1, available: 3, on_order: 0 },
      storerooms: [],
      asset_specific: false,
      inherited_from_type: true,
      fit_sources: ["asset_type"],
      asset_part_id: null,
      asset_type_part_id: "00000000-0000-4000-8000-000000000402",
      asset_notes: null,
      asset_type_notes: "Type spare",
      document_count: 0,
      documents: [],
    },
    {
      id: PART_A,
      scope: "shared",
      site_id: null,
      code: "PRT-0001",
      qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
      name: "Oil seal 6204",
      description: "Viton shaft seal",
      manufacturer: "Northstar",
      manufacturer_part_number: "NS-6204",
      stock_unit: "each",
      totals: { on_hand: 18, reserved: 3, available: 15, on_order: 2 },
      storerooms: [],
      asset_specific: true,
      inherited_from_type: true,
      fit_sources: ["asset", "asset_type"],
      asset_part_id: "00000000-0000-4000-8000-000000000301",
      asset_type_part_id: "00000000-0000-4000-8000-000000000401",
      asset_notes: "Drive end",
      asset_type_notes: "Standard shaft seal",
      document_count: 1,
      documents: [
        {
          id: "00000000-0000-4000-8000-000000000501",
          title: "Seal drawing",
          newest: {
            id: "00000000-0000-4000-8000-000000000601",
            number: 3,
            file_name: "seal-6204-v3.pdf",
            mime_type: "application/pdf",
            byte_size: 102400,
            view: "pdf",
          },
          keep_on_phones: true,
          phone_availability: "kept_on_phones",
          open_notes: 2,
        },
      ],
    },
  ],
  can_edit_asset_parts: true,
  can_edit_type_parts: false,
};

const typeView: AssetTypePartsView = {
  asset_type: { id: TYPE_ID, name: "Pump" },
  parts: [
    {
      id: PART_A,
      scope: "shared",
      site_id: null,
      code: "PRT-0001",
      qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
      name: "Oil seal 6204",
      description: "Viton shaft seal",
      manufacturer: "Northstar",
      manufacturer_part_number: "NS-6204",
      stock_unit: "each",
      totals: { on_hand: 18, reserved: 3, available: 15, on_order: 2 },
      storerooms: [],
      asset_type_part_id: "00000000-0000-4000-8000-000000000401",
      notes: "Standard shaft seal",
      document_count: 0,
      documents: [],
    },
  ],
  can_edit_type_parts: true,
};

interface Sent {
  url: string;
  method: string;
  body: unknown;
}

function server(status: number, body?: unknown) {
  const sent: Sent[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return body === undefined
      ? new Response(null, { status })
      : Response.json(body, { status });
  };
  return { api: createPartsApi(fetchImpl), sent };
}

describe("web parts fit API client (#1104)", () => {
  it("lists asset compatible parts preserving server order, sources, notes, rights and stock", async () => {
    const { api, sent } = server(200, assetView);
    const res = await api.listAssetParts(SITE_ID, ASSET_ID);
    assert.deepEqual(res, { ok: true, value: assetView });
    assert.deepEqual(sent, [
      {
        url: `/api/sites/${SITE_ID}/assets/${ASSET_ID}/parts`,
        method: "GET",
        body: undefined,
      },
    ]);
  });

  it("links and unlinks an asset-specific part without altering type fit", async () => {
    const added: AddAssetPartAnswer = {
      ...assetView,
      asset_part_id: "00000000-0000-4000-8000-000000000301",
    };
    const post = server(201, added);
    const addRes = await post.api.addAssetPart(SITE_ID, ASSET_ID, {
      part_id: PART_A,
      notes: "Drive end",
    });
    assert.deepEqual(addRes, { ok: true, value: added });
    assert.deepEqual(post.sent, [
      {
        url: `/api/sites/${SITE_ID}/assets/${ASSET_ID}/parts`,
        method: "POST",
        body: { part_id: PART_A, notes: "Drive end" },
      },
    ]);

    const del = server(200, assetView);
    const delRes = await del.api.removeAssetPart(SITE_ID, ASSET_ID, PART_A);
    assert.deepEqual(delRes, { ok: true, value: assetView });
    assert.deepEqual(del.sent, [
      {
        url: `/api/sites/${SITE_ID}/assets/${ASSET_ID}/parts/${PART_A}`,
        method: "DELETE",
        body: {},
      },
    ]);
  });

  it("lists, links and unlinks asset-type shared parts", async () => {
    const list = server(200, typeView);
    const listRes = await list.api.listAssetTypeParts(SITE_ID, TYPE_ID);
    assert.deepEqual(listRes, { ok: true, value: typeView });
    assert.deepEqual(list.sent, [
      {
        url: `/api/sites/${SITE_ID}/asset-types/${TYPE_ID}/parts`,
        method: "GET",
        body: undefined,
      },
    ]);

    const added: AddAssetTypePartAnswer = {
      ...typeView,
      asset_type_part_id: "00000000-0000-4000-8000-000000000401",
    };
    const post = server(201, added);
    const addRes = await post.api.addAssetTypePart(SITE_ID, TYPE_ID, {
      part_id: PART_A,
      notes: "Standard shaft seal",
    });
    assert.deepEqual(addRes, { ok: true, value: added });
    assert.deepEqual(post.sent, [
      {
        url: `/api/sites/${SITE_ID}/asset-types/${TYPE_ID}/parts`,
        method: "POST",
        body: { part_id: PART_A, notes: "Standard shaft seal" },
      },
    ]);

    const del = server(200, { ...typeView, parts: [] });
    const delRes = await del.api.removeAssetTypePart(SITE_ID, TYPE_ID, PART_A);
    assert.deepEqual(delRes, { ok: true, value: { ...typeView, parts: [] } });
    assert.deepEqual(del.sent, [
      {
        url: `/api/sites/${SITE_ID}/asset-types/${TYPE_ID}/parts/${PART_A}`,
        method: "DELETE",
        body: {},
      },
    ]);
  });

  it("maps fit refusals and offline errors", async () => {
    for (const [status, error] of [
      [400, { error: "part_not_shared" }],
      [403, { error: "role_refused" }],
      [409, { error: "already_linked" }],
      [409, { error: "asset_retired" }],
      [400, { error: "bad_request", field: "notes", problem: "too_long" }],
    ] as const) {
      const { api } = server(status, error);
      const res = await api.addAssetTypePart(SITE_ID, TYPE_ID, {
        part_id: PART_A,
      });
      assert.deepEqual(res, { ok: false, error });
    }

    const offline = createPartsApi(async () => {
      throw new TypeError("offline");
    });
    assert.deepEqual(await offline.listAssetParts(SITE_ID, ASSET_ID), {
      ok: false,
      error: { error: "no_connection" },
    });
  });
});

it("resolves the notified transfer only through its site's projection", async () => {
  const from = {
    site_id: "source",
    site_name: "Source",
    bin_id: "a",
    bin_name: "A",
    storeroom_name: "Stock",
  };
  const to = {
    ...from,
    site_id: "destination",
    site_name: "Destination",
    bin_id: "b",
    bin_name: "B",
  };
  const shipment = {
    id: "shipment",
    sync_id: "projection",
    part_id: "part",
    part_name: "Seal",
    part_code: "P-001",
    quantity: 2,
    status: "in_transit",
    shipment_date: "2026-12-17",
    received_at: null,
    needs_rate: false,
    source: from,
    destination: to,
    cost: null,
  };
  const api = createPartsApi(async (path, init) => {
    assert.equal(init?.method, "GET");
    switch (path) {
      case "/api/sites/destination/part-transfers/projection":
        return Response.json(shipment);
      case "/api/sites/source/part-transfers/mismatched":
        return Response.json(shipment);
      case "/api/sites/unrelated/part-transfers/projection":
        return Response.json({ error: "not_found" }, { status: 404 });
      default:
        assert.fail(String(path));
    }
  });
  assert.deepEqual(
    await api.transferByProjection?.("destination", "projection"),
    shipment,
  );
  await assert.rejects(
    api.transferByProjection?.("source", "mismatched") ?? assert.fail(),
    /invalid_shipment/,
  );
  await assert.rejects(
    api.transferByProjection?.("unrelated", "projection") ?? assert.fail(),
    /not_found/,
  );
});
