import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  AssetPartsView,
  AssetTypePartsView,
  CompatiblePartView,
  PartSummary,
} from "@hum/session";
import {
  createDocumentsApi,
  parseDocumentDetail,
  parseOwnerDocuments,
} from "../src/documents-api.ts";
import { ownerDocumentsList } from "../src/documents-model.ts";
import {
  canEditAssetSpares,
  canEditTypeSpares,
  dedupeTypeParts,
  fitListReducer,
  fitNotesForPart,
  fitSourceLabels,
  initialFitListState,
  isAccessLossError,
  mapLinkPartFailure,
  mapUnlinkPartFailure,
  orderCompatibleParts,
  originForSite,
  shownFitData,
  validateLinkPart,
} from "../src/parts-fit-model.ts";

function makePart(overrides: Partial<PartSummary> = {}): PartSummary {
  return {
    id: "part-1",
    scope: "shared",
    site_id: null,
    code: "PRT-0001",
    qr_token: "p_tok1",
    name: "Oil seal 6204",
    description: null,
    manufacturer: null,
    manufacturer_part_number: null,
    stock_unit: "each",
    totals: { on_hand: 20, reserved: 5, available: 15, on_order: 4 },
    storerooms: [],
    ...overrides,
  };
}

function makeCompat(
  overrides: Partial<CompatiblePartView> = {},
): CompatiblePartView {
  return {
    ...makePart(overrides),
    asset_specific: false,
    inherited_from_type: false,
    fit_sources: [],
    asset_part_id: null,
    asset_type_part_id: null,
    asset_notes: null,
    asset_type_notes: null,
    document_count: 0,
    documents: [],
    ...overrides,
  };
}

describe("parts-fit-model (#1104)", () => {
  it("orders direct matches (including dual fits) before inherited-only and deduplicates by part ID", () => {
    const inheritedOnly = makeCompat({
      id: "part-inherited",
      code: "PRT-0002",
      name: "Bearing 6204",
      inherited_from_type: true,
      fit_sources: ["asset_type"],
      asset_type_part_id: "atp-1",
    });
    const dualFit = makeCompat({
      id: "part-dual",
      code: "PRT-0001",
      name: "Oil seal 6204",
      asset_specific: true,
      inherited_from_type: true,
      fit_sources: ["asset", "asset_type"],
      asset_part_id: "ap-1",
      asset_type_part_id: "atp-2",
    });
    const directOnly = makeCompat({
      id: "part-direct",
      code: "PRT-0003",
      name: "Gasket kit",
      scope: "local",
      site_id: "site-1",
      asset_specific: true,
      fit_sources: ["asset"],
      asset_part_id: "ap-2",
    });

    const ordered = orderCompatibleParts([
      inheritedOnly,
      dualFit,
      dualFit,
      directOnly,
    ]);
    assert.deepEqual(
      ordered.map((p) => p.id),
      ["part-dual", "part-direct", "part-inherited"],
    );
  });

  it("keeps distinct part IDs with the same name as separate rows distinguished by code", () => {
    const first = makeCompat({
      id: "part-a",
      code: "PRT-0101",
      name: "Oil seal 6204",
      asset_specific: true,
      fit_sources: ["asset"],
    });
    const second = makeCompat({
      id: "part-b",
      code: "PRT-0102",
      name: "Oil seal 6204",
      inherited_from_type: true,
      fit_sources: ["asset_type"],
    });
    const ordered = orderCompatibleParts([second, first]);
    assert.equal(ordered.length, 2);
    assert.deepEqual(
      ordered.map((p) => p.code),
      ["PRT-0101", "PRT-0102"],
    );
  });

  it("formats source labels and keeps notes with their respective sources", () => {
    const dual = makeCompat({
      asset_specific: true,
      inherited_from_type: true,
      asset_notes: "Replace on shaft end",
      asset_type_notes: "Standard pump seal",
    });
    assert.deepEqual(fitSourceLabels(dual, "Pump"), [
      "This asset",
      "From Pump",
    ]);
    assert.deepEqual(fitNotesForPart(dual, "Pump"), [
      {
        source: "asset",
        sourceLabel: "This asset",
        text: "Replace on shaft end",
      },
      {
        source: "asset_type",
        sourceLabel: "From Pump",
        text: "Standard pump seal",
      },
    ]);

    const afterAssetUnlink = makeCompat({
      asset_specific: false,
      inherited_from_type: true,
      asset_notes: null,
      asset_type_notes: "Standard pump seal",
    });
    assert.deepEqual(fitSourceLabels(afterAssetUnlink, "Pump"), ["From Pump"]);
    assert.deepEqual(fitNotesForPart(afterAssetUnlink, "Pump"), [
      {
        source: "asset_type",
        sourceLabel: "From Pump",
        text: "Standard pump seal",
      },
    ]);
  });

  it("deduplicates asset type spare parts by part ID", () => {
    const part = {
      ...makePart({ id: "part-1" }),
      asset_type_part_id: "atp-1",
      notes: "Use two",
      document_count: 0,
      documents: [],
    };
    const deduped = dedupeTypeParts([part, part]);
    assert.equal(deduped.length, 1);
  });

  it("rejects local items on asset type with 'Choose a shared part' and allows local on asset", () => {
    const localPart = makePart({
      id: "part-local",
      scope: "local",
      site_id: "site-1",
    });
    const sharedPart = makePart({
      id: "part-shared",
      scope: "shared",
      site_id: null,
    });
    const emptySet = new Set<string>();

    assert.equal(
      validateLinkPart("asset_type", localPart, emptySet, true),
      "Choose a shared part",
    );
    assert.equal(
      validateLinkPart("asset_type", sharedPart, emptySet, true),
      null,
    );
    assert.equal(validateLinkPart("asset", localPart, emptySet, true), null);
    assert.equal(
      validateLinkPart("asset", localPart, new Set(["part-local"]), true),
      "This part is already linked here.",
    );
    assert.match(
      validateLinkPart("asset", localPart, emptySet, false) ?? "",
      /No connection/,
    );
  });

  it("maps server link and unlink errors accurately", () => {
    assert.equal(
      mapLinkPartFailure({ error: "part_not_shared" }),
      "Choose a shared part",
    );
    assert.equal(
      mapLinkPartFailure({ error: "already_linked" }),
      "This part is already linked here.",
    );
    assert.match(mapLinkPartFailure({ error: "asset_retired" }), /retired/i);
    assert.match(
      mapUnlinkPartFailure("Oil seal 6204", { error: "role_refused" }),
      /permission/i,
    );
    assert.equal(isAccessLossError({ error: "role_refused" }), true);
    assert.equal(isAccessLossError({ error: "not_found" }), true);
    assert.equal(isAccessLossError({ error: "no_connection" }), false);
  });

  it("gates edit permissions by server flags, lifecycle state and online status", () => {
    const assetView = { can_edit_asset_parts: true } as AssetPartsView;
    assert.equal(canEditAssetSpares(assetView, false, true), true);
    assert.equal(canEditAssetSpares(assetView, true, true), false);
    assert.equal(canEditAssetSpares(assetView, false, false), false);
    assert.equal(
      canEditAssetSpares(
        { can_edit_asset_parts: false } as AssetPartsView,
        false,
        true,
      ),
      false,
    );

    const typeView = { can_edit_type_parts: true } as AssetTypePartsView;
    assert.equal(canEditTypeSpares(typeView, false, true), true);
    assert.equal(canEditTypeSpares(typeView, true, true), false);
    assert.equal(canEditTypeSpares(typeView, false, false), false);
  });

  it("manages loading, refresh failure, site switch reset, late response ignore and access loss", () => {
    let state = initialFitListState<string>("site-1:asset-1");
    assert.equal(shownFitData(state), null);

    state = fitListReducer(state, {
      type: "loaded",
      key: "site-1:asset-1",
      value: "first",
    });
    assert.equal(shownFitData(state), "first");

    // Failed refresh retains last loaded value for retry.
    state = fitListReducer(state, {
      type: "failed",
      key: "site-1:asset-1",
      error: { error: "no_connection" },
    });
    assert.equal(state.kind, "failed");
    assert.equal(shownFitData(state), "first");

    // Site switch resets immediately and ignores late responses for the old key.
    state = fitListReducer(state, { type: "reset", key: "site-2:asset-1" });
    assert.equal(state.kind, "loading");
    assert.equal(shownFitData(state), null);

    state = fitListReducer(state, {
      type: "loaded",
      key: "site-1:asset-1",
      value: "stale",
    });
    assert.equal(state.kind, "loading");
    assert.equal(shownFitData(state), null);

    // Access loss clears restricted data.
    state = fitListReducer(state, {
      type: "loaded",
      key: "site-2:asset-1",
      value: "site2-data",
    });
    state = fitListReducer(state, {
      type: "access_lost",
      key: "site-2:asset-1",
    });
    state = fitListReducer(state, {
      type: "loaded",
      key: "site-2:asset-1",
      value: "late-write",
    });
    assert.equal(state.kind, "access_lost");
    assert.equal(shownFitData(state), null);
  });

  it("clears Back origin return state when switching sites", () => {
    const origin = {
      kind: "asset" as const,
      siteId: "site-1",
      assetId: "asset-1",
      assetName: "Pump P-04",
      partId: "part-1",
      scrollTop: 240,
    };
    assert.deepEqual(originForSite(origin, "site-1"), origin);
    assert.equal(originForSite(origin, "site-2"), null);
  });

  it("loads and parses part technical documents through /api/parts/:id/documents", async () => {
    let seenUrl = "";
    const payload = {
      owner: {
        kind: "part",
        id: "part-1",
        name: "Oil seal 6204",
        code: "PRT-0001",
      },
      documents: [
        {
          id: "doc-1",
          title: "Shaft seal drawing",
          owner: { kind: "part", id: "part-1", name: "Oil seal 6204" },
          newest: {
            id: "ver-1",
            number: 2,
            file_name: "seal-6204-rev2.pdf",
            mime_type: "application/pdf",
            byte_size: 4096,
            verified_at: "2026-12-16T10:00:00.000Z",
            created_by_name: "Priya Nair",
            digest: "abc123",
            part_size: 4096,
          },
          open_notes: 1,
          archived_at: null,
          keep_on_phones: true,
        },
      ],
      powers: {
        open: true,
        edit: true,
        note: true,
        approve: false,
        use_version: false,
        keep_on_phones: true,
      },
      max_file_bytes: 104_857_600,
    };

    const parsedOwner = parseOwnerDocuments(payload);
    assert.equal(parsedOwner.owner.kind, "part");
    assert.equal(parsedOwner.owner.code, "PRT-0001");
    const list = ownerDocumentsList(parsedOwner);
    assert.equal(list.count, 1);
    assert.equal(list.powers.keep_on_phones, true);

    const api = createDocumentsApi(async (input) => {
      seenUrl = String(input);
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const result = await api.forOwner("part", "part-1");
    assert.equal(seenUrl, "/api/parts/part-1/documents");
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.value.documents[0]?.title, "Shaft seal drawing");
    }

    const firstDoc = payload.documents[0];
    assert.ok(firstDoc);
    const detail = parseDocumentDetail({
      id: "doc-1",
      title: "Shaft seal drawing",
      owner: { kind: "part", id: "part-1", name: "Oil seal 6204" },
      archived_at: null,
      versions: [firstDoc.newest],
      notes: [
        {
          id: "note-1",
          note: "Check bore tolerance on rev 2",
          version_number: 2,
          created_at: "2026-12-16T11:00:00.000Z",
          created_by_name: "Dana Reyes",
        },
      ],
      powers: payload.powers,
      max_file_bytes: payload.max_file_bytes,
      keep_on_phones: true,
    });
    assert.equal(detail.owner.kind, "part");
    assert.equal(detail.keep_on_phones, true);
    assert.equal(detail.notes.length, 1);
  });
});
