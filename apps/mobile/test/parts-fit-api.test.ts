import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AddAssetPartAnswer,
  type AddAssetTypePartAnswer,
  type AssetPartsView,
  type AssetTypePartsView,
  partUsagePeriod,
} from "@hum/session";
import { partsApi } from "../src/parts/api.ts";

const SERVER = "https://hum.example";
const TOKEN = "test-session-token";
const SITE_ID = "00000000-0000-4000-8000-000000000010";
const ASSET_ID = "00000000-0000-4000-8000-000000000020";
const TYPE_ID = "00000000-0000-4000-8000-000000000030";
const PART_A = "00000000-0000-4000-8000-000000000101";

const assetView: AssetPartsView = {
  asset: {
    id: ASSET_ID,
    code: "P-04",
    name: "Pump P-04",
    asset_type: { id: TYPE_ID, name: "Pump" },
  },
  parts: [
    {
      id: PART_A,
      scope: "shared",
      site_id: null,
      code: "PRT-0001",
      qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
      name: "Oil seal 6204",
      description: null,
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
          open_notes: null,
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
      description: null,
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
  auth: string | null;
  body: unknown;
}

function client(status: number, body?: unknown) {
  const sent: Sent[] = [];
  const api = partsApi(SERVER, TOKEN, {
    fetch: async (url, init) => {
      sent.push({
        url,
        method: init.method ?? "GET",
        auth: new Headers(init.headers).get("authorization"),
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      });
      return body === undefined
        ? new Response(null, { status })
        : Response.json(body, { status });
    },
  });
  return { api, sent };
}

it("loads a Santiago calendar day through the signed-in parts API", async () => {
  const { api, sent } = client(200, {
    movements: [],
    usage: { issued: "3.125", returned: "1.100", net_used: "2.025" },
    next_cursor: null,
  });
  assert.ok(api.partUsage);
  const storeroom = "00000000-0000-4000-8000-000000000401";
  const period = partUsagePeriod(
    "2026-09-06",
    "2026-09-06",
    "America/Santiago",
  );
  assert.ok(period);
  const scope = { storeroom, ...period, mode: "usage" as const };
  const result = await api.partUsage(
    SITE_ID,
    PART_A,
    scope,
    "next|row",
    new AbortController().signal,
  );
  assert.deepEqual(result, {
    kind: "ok",
    value: {
      movements: [],
      usage: { issued: "3.125", returned: "1.100", netUsed: "2.025" },
      nextCursor: null,
    },
  });
  const request = sent[0];
  assert.ok(request);
  const url = new URL(request.url);
  assert.equal(url.pathname, `/api/sites/${SITE_ID}/parts/${PART_A}/usage`);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    storeroom_id: storeroom,
    from: "2026-09-06T04:00:00.000Z",
    until: "2026-09-07T03:00:00.000Z",
    mode: "usage",
    cursor: "next|row",
  });
  assert.equal(request.auth, `Bearer ${TOKEN}`);
  assert.equal(request.method, "GET");
});

describe("mobile parts fit API client (#1104)", () => {
  it("lists, links and unlinks asset parts with bearer auth", async () => {
    const list = client(200, assetView);
    assert.deepEqual(await list.api.listAssetParts(SITE_ID, ASSET_ID), {
      kind: "ok",
      value: assetView,
    });
    assert.deepEqual(list.sent, [
      {
        url: `${SERVER}/api/sites/${SITE_ID}/assets/${ASSET_ID}/parts`,
        method: "GET",
        auth: `Bearer ${TOKEN}`,
        body: undefined,
      },
    ]);

    const added: AddAssetPartAnswer = {
      ...assetView,
      asset_part_id: "00000000-0000-4000-8000-000000000301",
    };
    const add = client(201, added);
    assert.deepEqual(
      await add.api.addAssetPart(SITE_ID, ASSET_ID, {
        part_id: PART_A,
        notes: "Drive end",
      }),
      { kind: "ok", value: added },
    );
    assert.deepEqual(add.sent, [
      {
        url: `${SERVER}/api/sites/${SITE_ID}/assets/${ASSET_ID}/parts`,
        method: "POST",
        auth: `Bearer ${TOKEN}`,
        body: { part_id: PART_A, notes: "Drive end" },
      },
    ]);

    const remove = client(200, assetView);
    assert.deepEqual(
      await remove.api.removeAssetPart(SITE_ID, ASSET_ID, PART_A),
      { kind: "ok", value: assetView },
    );
    assert.deepEqual(remove.sent, [
      {
        url: `${SERVER}/api/sites/${SITE_ID}/assets/${ASSET_ID}/parts/${PART_A}`,
        method: "DELETE",
        auth: `Bearer ${TOKEN}`,
        body: {},
      },
    ]);
  });

  it("lists, links and unlinks asset-type parts with bearer auth", async () => {
    const list = client(200, typeView);
    assert.deepEqual(await list.api.listAssetTypeParts(SITE_ID, TYPE_ID), {
      kind: "ok",
      value: typeView,
    });
    assert.deepEqual(list.sent, [
      {
        url: `${SERVER}/api/sites/${SITE_ID}/asset-types/${TYPE_ID}/parts`,
        method: "GET",
        auth: `Bearer ${TOKEN}`,
        body: undefined,
      },
    ]);

    const added: AddAssetTypePartAnswer = {
      ...typeView,
      asset_type_part_id: "00000000-0000-4000-8000-000000000401",
    };
    const add = client(201, added);
    assert.deepEqual(
      await add.api.addAssetTypePart(SITE_ID, TYPE_ID, {
        part_id: PART_A,
        notes: "Standard shaft seal",
      }),
      { kind: "ok", value: added },
    );
    assert.deepEqual(add.sent, [
      {
        url: `${SERVER}/api/sites/${SITE_ID}/asset-types/${TYPE_ID}/parts`,
        method: "POST",
        auth: `Bearer ${TOKEN}`,
        body: { part_id: PART_A, notes: "Standard shaft seal" },
      },
    ]);

    const remove = client(200, { ...typeView, parts: [] });
    assert.deepEqual(
      await remove.api.removeAssetTypePart(SITE_ID, TYPE_ID, PART_A),
      { kind: "ok", value: { ...typeView, parts: [] } },
    );
    assert.deepEqual(remove.sent, [
      {
        url: `${SERVER}/api/sites/${SITE_ID}/asset-types/${TYPE_ID}/parts/${PART_A}`,
        method: "DELETE",
        auth: `Bearer ${TOKEN}`,
        body: {},
      },
    ]);
  });

  it("maps fit refusals and unreachable responses", async () => {
    for (const [status, error] of [
      [400, { error: "part_not_shared" }],
      [403, { error: "role_refused" }],
      [409, { error: "already_linked" }],
      [409, { error: "asset_retired" }],
    ] as const) {
      const { api } = client(status, error);
      assert.deepEqual(
        await api.addAssetTypePart(SITE_ID, TYPE_ID, { part_id: PART_A }),
        { kind: "refused", error },
      );
    }

    const { api } = client(503);
    assert.deepEqual(await api.listAssetParts(SITE_ID, ASSET_ID), {
      kind: "unreachable",
    });
  });
});
