import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  companyMapping,
  type ImportMapping,
  joinChoices,
  MAX_STOCK_UNIT_LENGTH,
  parseImportPreview,
  readBinChoices,
  readImportMapping,
  takesMatches,
} from "@hum/session";

const BIN = "0d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1482";
const mapping = (more: Partial<ImportMapping> = {}): ImportMapping => ({
  kind: "part",
  columns: ["name", "stock_unit", "storeroom", "bin"],
  identify: null,
  ...more,
});

describe("what an import is told about parts (#1482)", () => {
  it("takes a bin choice once for each pair of words, blanks included", () => {
    const main = { storeroom: "Main", bin: "A1", target: { id: BIN } };
    const blank = { storeroom: "", bin: "", target: "left_out" };
    assert.deepEqual(readBinChoices([main, blank]), [main, blank]);
    assert.deepEqual(
      readBinChoices([{ ...main, target: { id: BIN.toUpperCase() } }]),
      [main],
    );
    for (const [why, bad] of Object.entries({
      "not a list": main,
      "a repeated pair": [main, { ...main, target: "left_out" }],
      "an unknown key": [{ ...main, site: "x" }],
      "an unknown key in the target": [
        { ...main, target: { id: BIN, name: "A1" } },
      ],
      "no bin": [{ storeroom: "Main", target: { id: BIN } }],
      "an id that is none": [{ ...main, target: { id: "A1" } }],
      "no answer": [{ ...main, target: null }],
    }))
      assert.equal(readBinChoices(bad), null, why);
  });

  it("reads a stock unit only for parts, and keeps leaving them out apart from no answer", () => {
    const read = (more: object) =>
      readImportMapping({ ...mapping(), ...more }, 4);
    assert.equal(read({ stock_unit: "each" })?.stock_unit, "each");
    assert.equal(read({ stock_unit: null })?.stock_unit, null);
    assert.ok(!("stock_unit" in (read({}) ?? { stock_unit: "" })));
    assert.equal(read({ stock_unit: "" }), null);
    assert.equal(
      read({ stock_unit: "x".repeat(MAX_STOCK_UNIT_LENGTH + 1) }),
      null,
    );
    assert.equal(
      readImportMapping(
        { kind: "asset", columns: ["name"], identify: null, stock_unit: "ea" },
        1,
      ),
      null,
    );
  });

  it("matches values of a unit, storeroom and bin, and never of a part's name or amounts", () => {
    assert.deepEqual(
      (["stock_unit", "storeroom", "bin", "name", "quantity"] as const).map(
        (field) => takesMatches("part", field),
      ),
      [true, true, true, false, false],
    );
    assert.ok(takesMatches("asset", "name"));
  });

  it("keeps the unit and its matches for the company, and nothing that names a site's bins", () => {
    const unit = { column: 1, matches: [{ from: "EA", to: "each" }] };
    const saved = companyMapping(
      mapping({
        stock_unit: "each",
        rules: [
          unit,
          { column: 2, matches: [{ from: "MAIN", to: "North store" }] },
          { column: 3, matches: [{ from: "1", to: "Shelf 1" }] },
        ],
      }),
    );
    assert.deepEqual(saved, mapping({ stock_unit: "each", rules: [unit] }));
  });

  it("joins two files of one layout unless they chose different units", () => {
    const join = (a: Partial<ImportMapping>, b: Partial<ImportMapping>) =>
      joinChoices(
        { headers: ["a", "b", "c", "d"], mappings: [mapping(a)] },
        { headers: ["a", "b", "c", "d"], mappings: [mapping(b)] },
      )?.mappings[0]?.stock_unit;
    assert.equal(join({}, { stock_unit: "each" }), "each");
    assert.equal(join({ stock_unit: "each" }, { stock_unit: "each" }), "each");
    assert.equal(
      join({ stock_unit: "each" }, { stock_unit: "box" }),
      undefined,
    );
    assert.equal(join({ stock_unit: "each" }, { stock_unit: null }), undefined);
  });

  it("reads the bins and units a preview asks about", () => {
    const parts = {
      places: [
        {
          storeroom: "Main",
          bin: "",
          source: "p.csv",
          records: 2,
          target: null,
        },
      ],
      bins: [{ id: BIN, name: "A1", storeroom: "Main" }],
      no_unit: 3,
    };
    const preview = {
      parts,
      outcomes: [],
      counts: { new: 0, no_change: 0, skipped: 0, left_out: 0, error: 0 },
      digest: "d",
    };
    assert.deepEqual(parseImportPreview(preview).parts, parts);
    assert.throws(() =>
      parseImportPreview({
        ...preview,
        parts: { ...parts, bins: [{ id: "A1", name: "A1", storeroom: "" }] },
      }),
    );
  });
});
