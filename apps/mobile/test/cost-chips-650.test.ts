import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

/** The JSX element that starts at `<Name`, through its closing `/>`. */
function element(code: string, name: string, from = 0) {
  const at = code.indexOf(`<${name}`, from);
  assert.ok(at >= 0, `<${name}`);
  return code.slice(at, code.indexOf("/>", at) + 2);
}

// Filters are one control everywhere (#631): Cost's chips are the shared
// 32pt/dp `Chip`, not chips built inline at radius 16 (#650).
describe("Cost filters use the shared phone Chip (#650)", () => {
  const rollup = read("../src/cost/AssetCostRollup.tsx");
  const readout = read("../src/cost/CostReadout.tsx");

  it("builds no chip of its own", () => {
    for (const code of [rollup, readout]) {
      assert.doesNotMatch(code, /borderRadius: 16/);
      assert.match(
        code,
        /import \{[^}]*\bChip\b[^}]*\} from "\.\.\/audit\/ui"/,
      );
    }
  });

  it("the roll-up's asset and kind chips are the shared Chip", () => {
    const chip = rollup.slice(rollup.indexOf("const chip = ("));
    assert.match(element(chip, "Chip"), /chosen=\{on\}/);
    assert.doesNotMatch(chip.slice(0, chip.indexOf("/>")), /<Press/);
  });

  it("asset chips carry the asset's type drawing and total, as on web", () => {
    assert.match(rollup, /drawing: \(id: string\) => string \| null;/);
    assert.match(rollup, /tree\.drawing\(id\)/);
    const chip = element(rollup, "Chip", rollup.indexOf("const chip = ("));
    assert.match(chip, /drawing=\{drawing\}/);
    assert.match(chip, /detail=\{/);
    const signedIn = read("../src/SignedIn.tsx");
    const tree = signedIn.slice(signedIn.indexOf("<AssetCostRollup"));
    assert.match(tree.slice(0, 1600), /drawing: \(of\) =>/);
  });

  it("the shared Chip can show a type drawing and a mono detail", () => {
    const ui = read("../src/audit/ui.tsx");
    const chip = ui.slice(ui.indexOf("export function Chip("));
    assert.match(chip, /drawing\?: string \| null;/);
    assert.match(chip, /detail\?: string;/);
    assert.match(chip, /<TypeIconSvg/);
  });

  it("the active kind is a removable shared Chip, beside `All` (DESIGN.md Filter the ledger)", () => {
    const chip = element(readout, "Chip");
    assert.match(chip, /onClear=\{onClear\}/);
    assert.match(chip, /\bchosen\b/);
    assert.match(readout, /mobile\.cost\.CostReadout\.all/);
    assert.doesNotMatch(readout, /mobile\.cost\.CostReadout\.clearKind/);
  });
});
