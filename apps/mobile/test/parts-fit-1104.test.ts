import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type {
  AssetPartsView,
  CompatiblePartView,
  PartDocumentRef,
} from "@hum/session";
import { fitCopy } from "../src/parts/fit-copy.ts";
import {
  createFitCache,
  dedupePartDocuments,
  fitErrorMessage,
  fitReducer,
  fitSourceLabels,
  fitSourceNotes,
  initialFitState,
  orderAssetParts,
  orderAssetTypeParts,
  PART_DETAILS_ORDER,
  partDocumentAvailability,
  partDocumentOwner,
  validateLinkPart,
} from "../src/parts/fit-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

function makeDoc(over: Partial<PartDocumentRef> = {}): PartDocumentRef {
  return {
    id: "doc-1",
    title: "Seal cross-section drawing",
    newest: {
      id: "ver-2",
      number: 2,
      file_name: "seal-6204-rev2.pdf",
      mime_type: "application/pdf",
      byte_size: 204800,
      view: "pdf",
    },
    keep_on_phones: true,
    phone_availability: "kept_on_phones",
    open_notes: 0,
    ...over,
  };
}

function makePart(over: Partial<CompatiblePartView> = {}): CompatiblePartView {
  return {
    id: "part-1",
    scope: "shared",
    site_id: null,
    code: "PRT-0001",
    qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
    name: "Oil seal 6204",
    description: null,
    manufacturer: null,
    manufacturer_part_number: null,
    stock_unit: "each",
    totals: { on_hand: 20, reserved: 5, available: 15, on_order: 4 },
    storerooms: [],
    asset_specific: true,
    inherited_from_type: false,
    fit_sources: ["asset"],
    asset_part_id: "ap-1",
    asset_type_part_id: null,
    asset_notes: null,
    asset_type_notes: null,
    document_count: 1,
    documents: [makeDoc()],
    ...over,
  };
}

describe("fitting spares ordering, deduplication and source labels (#1104)", () => {
  it("counts each part ID once, puts direct matches (including dual fits) before inherited-only", () => {
    const inheritedOnly = makePart({
      id: "part-inh",
      code: "PRT-0002",
      name: "Alpha Gasket",
      asset_specific: false,
      inherited_from_type: true,
      fit_sources: ["asset_type"],
      asset_part_id: null,
      asset_type_part_id: "atp-2",
      asset_type_notes: "Replace at every overhaul",
    });
    const dualDirect = makePart({
      id: "part-dual",
      code: "PRT-0001",
      name: "Oil seal 6204",
      asset_specific: true,
      inherited_from_type: true,
      fit_sources: ["asset", "asset_type"],
      asset_part_id: "ap-1",
      asset_type_part_id: "atp-1",
      asset_notes: "Drive end only",
      asset_type_notes: "Standard pump seal",
    });
    const duplicateOfDual = makePart({
      id: "part-dual",
      code: "PRT-0001",
      name: "Oil seal 6204",
      asset_specific: false,
      inherited_from_type: true,
      fit_sources: ["asset_type"],
    });
    const directOnly = makePart({
      id: "part-dir",
      code: "PRT-0003",
      name: "Beta Coupling",
      scope: "local",
      site_id: "site-1",
      asset_specific: true,
      inherited_from_type: false,
      fit_sources: ["asset"],
    });

    const ordered = orderAssetParts([
      inheritedOnly,
      dualDirect,
      duplicateOfDual,
      directOnly,
    ]);
    assert.equal(ordered.length, 3);
    assert.deepEqual(
      ordered.map((p) => p.id),
      ["part-dir", "part-dual", "part-inh"],
    );

    assert.ok(ordered[1] && ordered[2]);
    // Dual-fit labels and source-specific notes stay distinct and ordered.
    assert.deepEqual(fitSourceLabels(ordered[1], "Pump"), [
      "This asset",
      "From Pump",
    ]);
    assert.deepEqual(fitSourceNotes(ordered[1], "Pump"), [
      { source: "asset", label: "This asset: Drive end only" },
      { source: "asset_type", label: "From Pump: Standard pump seal" },
    ]);

    // Inherited-only shows only type source and type note.
    assert.deepEqual(fitSourceLabels(ordered[2], "Pump"), ["From Pump"]);
    assert.deepEqual(fitSourceNotes(ordered[2], "Pump"), [
      { source: "asset_type", label: "From Pump: Replace at every overhaul" },
    ]);
  });

  it("distinguishes same-name parts with distinct IDs by code", () => {
    const a = makePart({ id: "p-b", code: "PRT-0020", name: "O-ring" });
    const b = makePart({ id: "p-a", code: "PRT-0010", name: "O-ring" });
    const ordered = orderAssetParts([a, b]);
    assert.equal(ordered.length, 2);
    assert.deepEqual(
      ordered.map((p) => p.code),
      ["PRT-0010", "PRT-0020"],
    );

    const typeOrdered = orderAssetTypeParts([
      {
        ...a,
        asset_type_part_id: "atp-b",
        notes: null,
      },
      {
        ...b,
        asset_type_part_id: "atp-a",
        notes: null,
      },
    ]);
    assert.equal(typeOrdered.length, 2);
    assert.deepEqual(
      typeOrdered.map((p) => p.code),
      ["PRT-0010", "PRT-0020"],
    );
  });

  it("keeps inherited row and count 1 after removing direct source on a dual-fit part", () => {
    const afterRemoveDirect: AssetPartsView = {
      asset: {
        id: "asset-1",
        code: "P-04",
        name: "Pump P-04",
        asset_type: { id: "type-1", name: "Pump" },
      },
      parts: [
        makePart({
          id: "part-dual",
          asset_specific: false,
          inherited_from_type: true,
          fit_sources: ["asset_type"],
          asset_part_id: null,
          asset_type_part_id: "atp-1",
          asset_notes: null,
          asset_type_notes: "Standard pump seal",
        }),
      ],
      can_edit_asset_parts: true,
      can_edit_type_parts: false,
    };

    const ordered = orderAssetParts(afterRemoveDirect.parts);
    assert.equal(ordered.length, 1);
    assert.ok(ordered[0]);
    assert.deepEqual(fitSourceLabels(ordered[0], "Pump"), ["From Pump"]);
  });
});

describe("link validation, error copy and type shared-only rule (#1104)", () => {
  it("rejects local items on an asset type with 'Choose a shared part'", () => {
    const localPart = makePart({ scope: "local", site_id: "site-1" });
    const sharedPart = makePart({ scope: "shared", site_id: null });

    assert.equal(
      validateLinkPart({
        target: "asset_type",
        selectedPart: localPart,
        online: true,
      }),
      "Choose a shared part",
    );
    assert.equal(
      validateLinkPart({
        target: "asset_type",
        selectedPart: sharedPart,
        online: true,
      }),
      null,
    );
    // Asset accepts both local and shared.
    assert.equal(
      validateLinkPart({
        target: "asset",
        selectedPart: localPart,
        online: true,
      }),
      null,
    );
    // Both block offline fit edits.
    assert.equal(
      validateLinkPart({
        target: "asset",
        selectedPart: sharedPart,
        online: false,
      }),
      fitCopy.offlineEditBlocked,
    );
  });

  it("maps server refusals to exact copy", () => {
    assert.equal(
      fitErrorMessage({ error: "part_not_shared" }),
      "Choose a shared part",
    );
    assert.equal(
      fitErrorMessage({ error: "already_linked" }),
      fitCopy.alreadyLinked,
    );
    assert.equal(
      fitErrorMessage({ error: "asset_retired" }),
      fitCopy.assetRetired,
    );
    assert.equal(
      fitErrorMessage({ error: "role_refused" }),
      fitCopy.roleRefused,
    );
  });
});

describe("offline cache, site switch and access loss invalidation (#1104)", () => {
  it("isolates cache by site and clears stale rows on site switch or lost access", () => {
    const cache = createFitCache<AssetPartsView>();
    const view: AssetPartsView = {
      asset: { id: "a-1", code: "P-04", name: "Pump P-04", asset_type: null },
      parts: [makePart()],
      can_edit_asset_parts: true,
      can_edit_type_parts: false,
    };
    cache.set("site-a", "a-1", view);
    assert.equal(cache.get("site-a", "a-1")?.value.parts.length, 1);
    assert.equal(cache.get("site-b", "a-1"), null);

    cache.clearSite("site-a");
    assert.equal(cache.get("site-a", "a-1"), null);
  });

  it("fitReducer ignores stale responses from previous site/target and clears on access_lost", () => {
    const view: AssetPartsView = {
      asset: { id: "a-1", code: "P-04", name: "Pump P-04", asset_type: null },
      parts: [makePart()],
      can_edit_asset_parts: true,
      can_edit_type_parts: false,
    };
    let state = initialFitState<AssetPartsView>("site-a", "a-1");
    state = fitReducer(state, {
      type: "loaded",
      siteId: "site-a",
      targetId: "a-1",
      view,
      offline: false,
    });
    assert.equal(state.load.kind, "loaded");

    // Switching site resets state to loading immediately.
    state = fitReducer(state, {
      type: "target_changed",
      siteId: "site-b",
      targetId: "a-1",
    });
    assert.equal(state.siteId, "site-b");
    assert.equal(state.load.kind, "loading");

    // Late response from site-a is ignored.
    const afterLate = fitReducer(state, {
      type: "loaded",
      siteId: "site-a",
      targetId: "a-1",
      view,
      offline: false,
    });
    assert.equal(afterLate.load.kind, "loading");

    // Access lost clears data.
    const lost = fitReducer(afterLate, {
      type: "access_lost",
      siteId: "site-b",
      targetId: "a-1",
    });
    assert.equal(lost.load.kind, "failed");
  });
});

describe("assigned work offline document availability (#1104 / Documents 7)", () => {
  it("deduplicates technical documents by document ID across fitting parts", () => {
    const sharedDoc = makeDoc({ id: "doc-shared" });
    const otherDoc = makeDoc({ id: "doc-other", title: "Bearing spec" });
    const parts = [
      makePart({ id: "p-1", documents: [sharedDoc, otherDoc] }),
      makePart({ id: "p-2", documents: [sharedDoc] }),
    ];
    const deduped = dedupePartDocuments(parts);
    assert.equal(deduped.length, 2);
    assert.deepEqual(
      deduped.map((d) => d.id),
      ["doc-shared", "doc-other"],
    );
  });

  it("shows 'On this phone' only for exact saved version and 'Connection needed' when missing offline", () => {
    assert.deepEqual(partDocumentAvailability({ kind: "on_phone" }, false), {
      kind: "on_phone",
      label: "On this phone",
    });
    assert.deepEqual(
      partDocumentAvailability({ kind: "saving", percent: 40 }, true),
      { kind: "saving", percent: 40, label: "Saving · 40%" },
    );
    assert.deepEqual(
      partDocumentAvailability({ kind: "connection_needed" }, false),
      { kind: "connection_needed", label: "Connection needed" },
    );
    assert.deepEqual(
      partDocumentAvailability({ kind: "connection_needed" }, true),
      { kind: "online_only" },
    );
  });
});

describe("Part record Technical documents placement and screen wiring (#1104)", () => {
  it("places Technical documents immediately after Bins and before Vendors", () => {
    assert.deepEqual(
      [...PART_DETAILS_ORDER],
      ["totals", "bins", "technical_documents", "vendors"],
    );
    assert.deepEqual(partDocumentOwner({ id: "part-9", name: "Oil seal" }), {
      kind: "part",
      id: "part-9",
      name: "Oil seal",
    });
  });

  it("PartRecordView uses DocumentsEntry with partDocumentOwner and PART_DETAILS_ORDER", () => {
    const viewSrc = source("parts/PartRecordView.tsx");
    assert.match(viewSrc, /DocumentsEntry/);
    assert.match(viewSrc, /partDocumentOwner\(part\)/);
    assert.match(viewSrc, /PART_DETAILS_ORDER\.map\(/);
  });

  it("AssetDetails keeps asset DocumentsEntry separate from spareParts", () => {
    const assetDetailsSrc = source("assets/AssetDetails.tsx");
    assert.match(
      assetDetailsSrc,
      /<DocumentsEntry\s+owner=\{\{ kind: "asset", id: asset\.id, name: asset\.name \}\}/,
    );
    assert.match(assetDetailsSrc, /\{spareParts \?/);
  });

  it("TypeScreen replaces the later-version placeholder with AssetTypeSparePartsSection last in Details", () => {
    const typeSrc = source("asset-types/TypeScreen.tsx");
    assert.match(typeSrc, /<AssetTypeSparePartsSection\b/);
    assert.doesNotMatch(typeSrc, /<SparePartsRow\b/);
  });

  it("uses no banned glossary terms in fit copy", () => {
    const strings = [
      fitCopy.heading,
      fitCopy.technicalDocuments,
      fitCopy.emptyTitle,
      fitCopy.emptyAssetBody,
      fitCopy.emptyTypeBody,
      fitCopy.add,
      fitCopy.addTitle,
      fitCopy.addTypeHint,
      fitCopy.sourceAsset,
      fitCopy.sourceType("Pump"),
      fitCopy.availableLine(15, "each"),
      fitCopy.noteAsset("Drive end"),
      fitCopy.noteType("Pump", "Standard"),
      fitCopy.noteLabel,
      fitCopy.notePlaceholder,
      fitCopy.removeFromAsset,
      fitCopy.removeFromType("Pump"),
      fitCopy.choosePart,
      fitCopy.chooseSharedPart,
      fitCopy.alreadyLinked,
      fitCopy.assetRetired,
      fitCopy.roleRefused,
      fitCopy.offlineEditBlocked,
      fitCopy.offlineCached,
      fitCopy.connectionNeeded,
      fitCopy.offlineUnavailableBody,
      fitCopy.loadFailedTitle,
      fitCopy.loadFailedBody,
      fitCopy.removeFailed,
      fitCopy.searchFailed,
      fitCopy.onThisPhone,
      fitCopy.savingCopy(40),
      fitCopy.documentsCount(2),
      fitCopy.backTo("Pump P-04"),
    ];
    assertNoBannedTerms(strings);
  });
});
