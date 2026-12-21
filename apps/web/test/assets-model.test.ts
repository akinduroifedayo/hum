import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AssetDetail,
  type AssetRow,
  type AssetType,
  type AssetTypeField,
  buildAssetTree,
  type LocationRow,
} from "@hum/session";
import {
  type AssetFormTarget,
  anyPicture,
  assetNavigation,
  assetRegister,
  assetWrite,
  availableAssetParents,
  changeAssetDraftLocation,
  openAssetDraft,
  photoSrc,
  searchAssets,
} from "../src/assets-model.ts";
import { MATCH_LIMIT, searchTree } from "../src/locations-model.ts";

const site = "site";
const now = "2026-12-03T12:00:00.000Z";
const location = (id: string, parent_id: string | null): LocationRow => ({
  id,
  parent_id,
  site_id: site,
  name: id,
  code: `LOC-${id}`,
  version: 1,
  updated_at: now,
});
const asset = (
  n: number,
  location_id: string,
  parent_id: string | null,
): AssetRow => ({
  id: `asset-${n}`,
  parent_id,
  location_id,
  site_id: site,
  name: `Motor ${n}`,
  code: `AST-${String(n).padStart(4, "0")}`,
  state: "in_service",
  criticality: null,
  asset_type_id: null,
  version: 1,
});

describe("asset pictures in lists (#298)", () => {
  const photo = {
    kind: "media" as const,
    id: "f0700000-0000-4000-8000-000000000001",
  };
  const pump = { id: "type-pump", drawing: "02" } as unknown as AssetType;
  const types = new Map([[pump.id, pump]]);
  const bare = asset(1, "line", null);

  it("keeps a blank lane only when another row has a photo or a type icon", () => {
    assert.equal(anyPicture([bare, asset(2, "line", null)], types), false);
    assert.equal(
      anyPicture(
        [bare, { ...asset(2, "line", null), asset_type_id: pump.id }],
        types,
      ),
      true,
    );
    assert.equal(
      anyPicture(
        [bare, { ...asset(2, "line", null), main_photo: photo }],
        types,
      ),
      true,
    );
    assert.equal(
      anyPicture([{ ...bare, asset_type_id: "type-gone" }], types),
      false,
    );
  });

  it("asks the asset's protected route for its photo, and nothing without one", () => {
    assert.equal(photoSrc(bare), null);
    assert.equal(
      photoSrc({ ...bare, main_photo: photo }),
      `/api/assets/asset-1/main-photo/${photo.id}`,
    );
  });
});

describe("asset register", () => {
  const rows: AssetRow[] = [
    { ...asset(9, "line", null), state: "in_storage" },
    { ...asset(10, "line", null), has_reading_to_check: true },
    { ...asset(1, "dock", null), state: "out_of_service" },
    {
      ...asset(2, "line", "asset-10"),
      state: "retired",
      criticality: { safety: 2, quality: 3, production: 4, repairCost: 2 },
    },
  ];
  const tree = buildAssetTree(
    [location("dock", null), location("hall", null), location("line", "hall")],
    rows,
  );
  const byCode = { column: "code", descending: false } as const;
  it("includes nested equipment once and keeps reading alerts independent of service state", () => {
    const result = assetRegister(tree, rows, "hall", "", "readings", byCode);
    assert.deepEqual(
      result.rows.map((a) => a.id),
      ["asset-10"],
    );
    assert.deepEqual(result.counts, {
      all: 3,
      in_service: 1,
      out_of_service: 0,
      in_storage: 1,
      retired: 1,
      readings: 1,
      work: 0,
      stopped: 0,
    });
    assert.deepEqual(
      assetRegister(tree, rows, null, "motor 1", "all", byCode).rows.map(
        (a) => a.id,
      ),
      ["asset-1", "asset-10"],
    );
  });
  it("ranks the register by direct open jobs, retaining zeros and sorting legacy rows last", () => {
    const values = rows.map((a, i) => ({
      ...a,
      open_work_count: [0, 2, 13, undefined][i],
    }));
    const ranked = assetRegister(tree, values, null, "", "all", {
      column: "open_work_count",
      descending: true,
    });
    assert.deepEqual(
      ranked.rows.map((r) => r.open_work_count),
      [13, 2, 0, undefined],
    );
    const here = assetRegister(tree, values, "hall", "", "work", byCode);
    assert.deepEqual(
      here.rows.map((r) => r.id),
      ["asset-10"],
    );
    assert.equal(here.counts.work, 1);
    assert.equal(here.counts.readings, 1);
  });
  it("leaves unscored rows last, with a stable code order", () => {
    for (const descending of [true, false]) {
      const result = assetRegister(tree, rows, null, "", "all", {
        column: "criticality",
        descending,
      });
      assert.deepEqual(
        result.rows.map((a) => a.id),
        ["asset-2", "asset-1", "asset-9", "asset-10"],
      );
    }
    assert.equal(rows[0]?.id, "asset-9");
  });
});

describe("mixed asset navigation", () => {
  const places = [
    location("hall", null),
    location("line", "hall"),
    location("cell", "line"),
  ];
  const assets = Array.from({ length: 10_000 }, (_, i) =>
    asset(i + 1, "line", i > 0 && i < 7 ? `asset-${i}` : null),
  );
  const tree = buildAssetTree(places, assets);

  it("keeps closed branches out of the visible tree and puts locations before assets", () => {
    const rows = assetNavigation({
      tree,
      assets,
      siteName: site,
      expanded: new Set([null, "hall", "line"]),
      locationSearch: null,
      assetSearch: null,
      list: false,
    });
    assert.deepEqual(
      rows.slice(0, 6).map((row) => row.id),
      [null, "hall", "line", "cell", "asset-1", "asset-8"],
    );
    assert.equal(
      rows.find((row) => row.id === "asset-2"),
      undefined,
    );
    assert.equal(rows.find((row) => row.id === "line")?.count, 10_000);
  });

  it("finds records outside the open branch by code, brings their ancestors into the tree, and caps matches", () => {
    const rows = assetNavigation({
      tree,
      assets,
      siteName: site,
      expanded: new Set([null]),
      locationSearch: searchTree(tree.locations, "ast-0007"),
      assetSearch: searchAssets(tree, assets, "ast-0007", MATCH_LIMIT),
      list: false,
    });
    assert.deepEqual(
      rows.map((row) => row.id),
      [
        null,
        "hall",
        "line",
        "asset-1",
        "asset-2",
        "asset-3",
        "asset-4",
        "asset-5",
        "asset-6",
        "asset-7",
      ],
    );
    assert.equal(rows.at(-1)?.depth, 9);
    assert.equal(rows.at(-1)?.match, true);
    const broad = searchAssets(tree, assets, "motor", MATCH_LIMIT);
    assert.equal(broad.total, 10_000);
    assert.equal(broad.matches.size, MATCH_LIMIT);
  });

  it("finds locations and matching assets in List view without adding their ancestor rows", () => {
    const filtered = assetNavigation({
      tree,
      assets,
      siteName: site,
      expanded: new Set(),
      locationSearch: searchTree(tree.locations, "hall"),
      assetSearch: searchAssets(tree, assets, "hall", MATCH_LIMIT),
      list: true,
    });
    assert.deepEqual(
      filtered.map((row) => row.id),
      ["hall"],
    );
    const all = assetNavigation({
      tree,
      assets,
      siteName: site,
      expanded: new Set(),
      locationSearch: null,
      assetSearch: null,
      list: true,
    });
    assert.equal(all.length, 10_000);
    assert.equal(all.at(-1)?.code, "AST-10000");
  });
});

const field = (id: string, kind: AssetTypeField["kind"]): AssetTypeField => ({
  id,
  name: id,
  kind,
  required: true,
  usedOn: 0,
  samples: [],
});
const catalogType: AssetType = {
  id: "type",
  name: "Conveyor",
  starter: true,
  drawing: null,
  archivedAt: null,
  updatedAt: now,
  siteCount: 0,
  totalCount: 0,
  version: 1,
  defaults: null,
  defaultPms: [],
  frequentCheck: false,
  fields: [
    field("notes", "text"),
    field("length", "number"),
    field("service-day", "date"),
    field("guarded", "boolean"),
    {
      ...field("mount", "choice"),
      options: [
        { id: "horizontal", label: "Horizontal", removed: false },
        { id: "vertical", label: "Vertical", removed: true },
      ],
    },
  ],
  removedFields: [
    {
      ...field("old-length", "number"),
      removedAt: now,
      removedBy: "Test person",
    },
  ],
};

describe("asset form writes", () => {
  it("offers live parents from the chosen location and clears the parent on a location change", () => {
    const line = location("line", null);
    const utilities = location("utilities", null);
    const root = asset(1, line.id, null);
    const child = asset(2, line.id, root.id);
    const retired = { ...asset(3, line.id, null), state: "retired" } as const;
    const elsewhere = asset(4, utilities.id, null);
    const tree = buildAssetTree(
      [line, utilities],
      [root, child, retired, elsewhere],
    );
    assert.deepEqual(
      availableAssetParents(tree, line.id).map(({ id }) => id),
      [root.id, child.id],
    );
    assert.deepEqual(
      availableAssetParents(tree, utilities.id).map(({ id }) => id),
      [elsewhere.id],
    );

    const target = {
      kind: "create",
      id: "new",
      locationId: line.id,
      parent: null,
    } as const;
    const draft = {
      ...openAssetDraft(target),
      name: "New motor",
      parentId: child.id,
    };
    const first = assetWrite(target, draft, undefined);
    assert(first.ok && first.kind === "create");
    assert.equal(first.body.location_id, line.id);
    assert.equal(first.body.parent_id, child.id);

    const moved = assetWrite(
      target,
      changeAssetDraftLocation(draft, utilities.id),
      undefined,
    );
    assert(moved.ok && moved.kind === "create");
    assert.equal(moved.body.location_id, utilities.id);
    assert.equal(moved.body.parent_id, null);
  });

  it("creates a child asset with the default state and sends typed fields, leaving the code to the server", () => {
    const target: AssetFormTarget = {
      kind: "create",
      id: "new",
      locationId: "line",
      parent: asset(1, "line", null),
    };
    const draft = {
      ...openAssetDraft(target),
      name: " New motor ",
      typeId: catalogType.id,
      fields: {
        notes: " Fore ",
        length: "1,200.5",
        "service-day": "2026-12-03",
        guarded: "false",
        mount: "horizontal",
      },
    };
    const result = assetWrite(target, draft, catalogType);
    assert(result.ok && result.kind === "create");
    assert.equal(result.body.state, "in_service");
    assert.equal(result.body.location_id, "line");
    assert.equal(result.body.parent_id, "asset-1");
    assert.equal(result.body.name, "New motor");
    assert.equal("code" in result.body, false);
    assert.deepEqual(result.body.field_values, {
      notes: "Fore",
      length: 1200.5,
      "service-day": "2026-12-03",
      guarded: false,
      mount: "horizontal",
    });
  });

  const detail: AssetDetail = {
    ...asset(1, "line", null),
    asset_type_id: catalogType.id,
    created_at: now,
    updated_at: now,
    created_by: "Test person",
    may_edit: true,
    may_move: true,
    may_retire: false,
    may_score: false,
    criticality_source: null,
    criticality_by: {},
    make: null,
    model: null,
    serial_number: null,
    installed_on: null,
    field_values: {
      notes: "Aft",
      length: 2,
      "service-day": "2026-12-03",
      guarded: true,
      mount: "vertical",
      "old-length": 18,
    },
  };
  const target = { kind: "edit", detail } as const;

  it("preserves a saved removed choice, leaves removed fields to the server, and never sends state or parent on edit", () => {
    const draft = { ...openAssetDraft(target), fields: { length: "11" } };
    const result = assetWrite(target, draft, catalogType);
    assert(result.ok && result.kind === "edit");
    assert.deepEqual(result.body, {
      field_values: {
        notes: "Aft",
        length: 11,
        "service-day": "2026-12-03",
        guarded: true,
        mount: "vertical",
      },
    });
  });

  it("edits the nameplate without resending the asset's other fields", () => {
    const draft = openAssetDraft(target);
    draft.nameplate.serial_number = "  A18-32 ";
    assert.deepEqual(assetWrite(target, draft, catalogType), {
      ok: true,
      kind: "edit",
      body: { serial_number: "A18-32" },
    });
  });
});
