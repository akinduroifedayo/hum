import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AssetTypeField } from "../src/asset-types.ts";
import {
  type AssetState,
  assetFromRecord,
  assetNameProblem,
  buildAssetTree,
  nameplateProblem,
  parseAssetDetail,
  parseAssetError,
  parseAssetsView,
  readFieldDrafts,
  type TreeAsset,
} from "../src/assets.ts";
import type { TreeLocation } from "../src/locations.ts";

const loc = (
  id: string,
  parent_id: string | null,
  name = id,
): TreeLocation => ({ id, parent_id, name, code: `LOC-${id}` });

const asset = (
  id: string,
  location_id: string,
  parent_id: string | null,
  code: string | null = `AST-${id}`,
  state: AssetState = "in_service",
): TreeAsset => ({
  id,
  location_id,
  parent_id,
  name: `Asset ${id}`,
  code,
  state,
  asset_type_id: null,
});

const field = (
  kind: AssetTypeField["kind"],
  extra: Partial<AssetTypeField> = {},
): AssetTypeField => ({
  id: `f-${kind}`,
  name: kind,
  kind,
  required: false,
  usedOn: 0,
  samples: [],
  ...extra,
});

describe("asset tree", () => {
  const locations = [
    loc("hall", null),
    loc("line3", "hall"),
    loc("yard", null),
  ];
  const chain = ["a1", "a2", "a3", "a4", "a5", "a6"].map((id, i, all) =>
    asset(id, "line3", i === 0 ? null : (all[i - 1] as string)),
  );
  const tree = buildAssetTree(locations, [
    ...chain,
    asset("b1", "line3", null, null),
    asset("c1", "yard", null),
  ]);

  it("nests child assets to six levels and paths both trees", () => {
    assert.equal(tree.depth("a6"), 5);
    assert.deepEqual(
      tree.parents("a6").map((a) => a.id),
      ["a1", "a2", "a3", "a4", "a5"],
    );
    assert.deepEqual(
      tree.locationPath("a6").map((l) => l.id),
      ["hall", "line3"],
    );
    assert.equal(tree.countBelow("a1"), 5);
    assert.deepEqual(
      tree.children("a5").map((a) => a.id),
      ["a6"],
    );
  });

  it("lists roots by location, coded first, and counts assets through locations", () => {
    assert.deepEqual(
      tree.roots("line3").map((a) => a.id),
      ["a1", "b1"],
    );
    assert.equal(tree.countIn("line3"), 7);
    assert.equal(tree.countIn("hall"), 7);
    assert.equal(tree.countIn("yard"), 1);
  });

  it("offers parents from the chosen location only, in tree order", () => {
    assert.deepEqual(
      tree.parentChoices("line3").map((c) => [c.asset.id, c.depth]),
      [
        ["a1", 0],
        ["a2", 1],
        ["a3", 2],
        ["a4", 3],
        ["a5", 4],
        ["a6", 5],
        ["b1", 0],
      ],
    );
    assert.deepEqual(tree.parentChoices("yard").length, 1);
  });

  it("searches name and code with every word, giving both paths", () => {
    const [hit, ...rest] = tree.search("ast-A6", 10);
    assert.equal(rest.length, 0);
    assert.equal(hit?.asset.id, "a6");
    assert.equal(hit?.parents.length, 5);
    assert.deepEqual(
      hit?.locations.map((l) => l.name),
      ["hall", "line3"],
    );
    assert.equal(tree.search("asset", 3).length, 3);
    assert.deepEqual(tree.search("  ", 10), []);
  });

  it("counts through a deep chain of locations without a call stack limit", () => {
    const places = Array.from({ length: 10_000 }, (_, i) =>
      loc(String(i), i === 0 ? null : String(i - 1)),
    );
    const deep = buildAssetTree(places, [asset("leaf", "9999", null)]);
    assert.equal(deep.countIn("0"), 1);
    assert.equal(deep.countIn("9999"), 1);
  });

  it("keeps broken phone rows visible: missing or misplaced parents sit in their location", () => {
    const broken = buildAssetTree(locations, [
      asset("orphan", "line3", "gone"),
      asset("p", "yard", null),
      asset("stray", "line3", "p"),
      asset("lost", "nowhere", null),
    ]);
    assert.deepEqual(
      broken.roots("line3").map((a) => a.id),
      ["orphan", "stray"],
    );
    assert.equal(broken.get("lost")?.id, "lost");
    assert.equal(broken.search("lost", 5).length, 0);
  });
});

describe("asset forms", () => {
  it("reads every field kind, keeps unchanged values and refuses wrong ones", () => {
    const choice = field("choice", {
      options: [
        { id: "o1", label: "Red", removed: false },
        { id: "o2", label: "Old", removed: true },
      ],
    });
    const type = {
      fields: [
        field("text", { required: true }),
        field("number"),
        field("date"),
        field("boolean"),
        choice,
      ],
    };
    assert.deepEqual(
      readFieldDrafts(
        type,
        {
          "f-text": "  Frame 90 ",
          "f-number": "1,250.5",
          "f-date": "2026-02-28",
          "f-boolean": "false",
          "f-choice": "o1",
        },
        {},
      ),
      {
        values: {
          "f-text": "Frame 90",
          "f-number": 1250.5,
          "f-date": "2026-02-28",
          "f-boolean": false,
          "f-choice": "o1",
        },
        problems: {},
      },
    );
    assert.deepEqual(
      readFieldDrafts(
        type,
        { "f-text": "", "f-number": "ten", "f-date": "2026-02-30" },
        {},
      ).problems,
      { "f-text": "required", "f-number": "wrong_kind", "f-date": "bad_date" },
    );
    assert.deepEqual(
      readFieldDrafts(type, { "f-text": "x" }, { "f-choice": "o2" }).values,
      { "f-text": "x", "f-choice": "o2" },
    );
    assert.deepEqual(
      readFieldDrafts(type, { "f-text": "x", "f-choice": "o2" }, {}).problems,
      { "f-choice": "not_offered" },
    );
  });

  it("refuses ambiguous grouping and nondecimal numbers", () => {
    const type = { fields: [field("number")] };
    for (const value of ["1,5", "12,,000", "0x20"]) {
      assert.deepEqual(readFieldDrafts(type, { "f-number": value }, {}), {
        values: {},
        problems: { "f-number": "wrong_kind" },
      });
    }
  });

  it("checks names and nameplate entries as the database does", () => {
    assert.equal(assetNameProblem("  "), "blank");
    assert.equal(assetNameProblem("x".repeat(201)), "too_long");
    assert.equal(nameplateProblem("make", ""), null);
    assert.equal(
      nameplateProblem("serial_number", "x".repeat(201)),
      "too_long",
    );
    assert.equal(nameplateProblem("installed_on", "2019-03-12"), null);
    assert.equal(nameplateProblem("installed_on", "12 Mar 2019"), "bad_date");
  });
});

describe("asset API shapes", () => {
  const row = {
    id: "a",
    site_id: "s",
    location_id: "l",
    parent_id: null,
    name: "Main Conveyor C-3",
    code: "AST-0300",
    state: "in_service",
    asset_type_id: null,
    version: 1,
    criticality: null,
  };

  it("parses the list and the page", () => {
    const view = {
      assets: [row],
      may_edit: true,
      may_move: true,
      may_retire: false,
      may_score: true,
      recent_moves: [],
    };
    assert.deepEqual(parseAssetsView(view), view);
    assert.throws(() => parseAssetsView({ assets: [row], may_edit: true }));
    const page = parseAssetDetail({
      ...row,
      make: "Interroll",
      model: null,
      serial_number: null,
      installed_on: "2019-03-12",
      field_values: { f: 1, bad: null },
      created_at: "2026-01-01T00:00:00.000Z",
      created_by: "Dana Reyes",
      updated_at: "2026-01-01T00:00:00.000Z",
      may_edit: false,
      may_move: false,
      may_retire: true,
      may_score: false,
    });
    assert.deepEqual(page.field_values, { f: 1 });
    assert.equal(page.may_retire, true);
    assert.throws(() => parseAssetsView({ assets: [{ ...row, state: "x" }] }));
  });

  it("parses errors, refusals included, and nothing else", () => {
    assert.deepEqual(
      parseAssetError({ error: "asset_parent_other_location" }),
      {
        error: "asset_parent_other_location",
      },
    );
    assert.deepEqual(
      parseAssetError({
        error: "invalid",
        field: "field_values",
        problems: { f: "required" },
      }),
      { error: "invalid", field: "field_values", problems: { f: "required" } },
    );
    assert.deepEqual(
      parseAssetError({ error: "invalid", field: "reason", problem: "blank" }),
      { error: "invalid", field: "reason", problem: "blank" },
    );
    assert.deepEqual(parseAssetError({ error: "asset_children_changed" }), {
      error: "asset_children_changed",
    });
    assert.equal(parseAssetError({ error: "asset_place_fixed" }), null);
    assert.equal(parseAssetError({ error: "location_cycle" }), null);
  });

  it("reads a phone record, its code null until upload", () => {
    const a = assetFromRecord({
      id: "a",
      data: { location_id: "l", parent_id: null, name: "Pump", state: "x" },
    });
    assert.equal(a.code, null);
    assert.equal(a.state, "in_service");
    assert.deepEqual(a.field_values, {});
  });
});
