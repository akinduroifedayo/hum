import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #674: the amber Not scored chip carries its 14px triangle and question
// mark (DESIGN.md › Criticality chip). The #678 nav icons shipped in #720
// and keep their own checks.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("Not scored carries its icon (#674)", () => {
  it("the asset list and asset page chip draws the icon at 14", () => {
    const page = read("../src/locations/AssetPage.tsx");
    const chip = page.slice(page.indexOf("export function CritChip("));
    assert.match(
      chip.slice(0, 600),
      /\{chip\.level \? null : <Icon id="not-scored" size=\{14\} \/>\}/,
    );
  });

  it("the type rail and type nameplate chips draw it too", () => {
    for (const file of [
      "../src/asset-types/TypeRail.tsx",
      "../src/asset-types/AssetTypesPage.tsx",
    ]) {
      const src = read(file);
      assert.match(
        src,
        /className="at-chip is-amber">\s*<Icon id="not-scored" size=\{14\} \/>\s*\{words\.notScored\}/,
        file,
      );
    }
  });

  it("the amber chip spaces its icon from the word", () => {
    const css = read("../src/asset-types.css");
    assert.match(css, /\.at-chip\.is-amber \{[^}]*gap: 4px;/);
  });

  it("keeps the icon and Not scored on one line in narrow table cells", () => {
    const css = read("../src/asset-types.css");
    assert.match(css, /\.at-chip\.is-amber \{[^}]*white-space: nowrap;/);
    // The criticality column fits the chip with its icon (was 92px).
    const assets = read("../src/assets.css");
    const col = assets.match(
      /\.asset-table \.asset-col-crit \{[^}]*width: (\d+)px;/,
    );
    assert.ok(Number(col?.[1] ?? 0) >= 108, "criticality column fits the chip");
  });
});
