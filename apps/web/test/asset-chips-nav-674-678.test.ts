import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #674: the amber Not scored chip carries its 14px triangle and question
// mark (DESIGN.md › Criticality chip). #678: the sidebar draws Work orders,
// PMs, Assets and Parts from brand/icons, every nav item at 1.75 (Core
// Primitives › Navigation icons; BRAND.md §5).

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

describe("sidebar icons come from brand/icons (#678)", () => {
  const model = read("../src/shell-model.ts");
  const icon = read("../src/shell/Icon.tsx");

  it("Work orders, PMs, Assets and Parts use the brand files", () => {
    assert.match(model, /icon: "work-order",/);
    assert.match(model, /icon: "pm-schedule",/);
    assert.match(model, /icon: "asset",/);
    assert.match(model, /icon: "part",/);
    for (const old of [
      'icon: "doc"',
      'icon: "calendar"',
      'icon: "motor"',
      'icon: "cube"',
    ])
      assert.ok(!model.includes(old), old);
  });

  it("draws each from its brand/icons file", () => {
    const svg = (name: string) =>
      readFileSync(
        new URL(`../../../brand/icons/${name}.svg`, import.meta.url),
        "utf8",
      );
    for (const name of ["asset", "pm-schedule", "part", "work-order"]) {
      const block = icon.slice(
        icon.search(new RegExp(`\\n  "?${name}"?: \\(`)),
      );
      const ds = [...svg(name).matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
      assert.ok(ds.length > 0, name);
      for (const d of ds)
        assert.ok(block.slice(0, 600).includes(`d="${d}"`), `${name}: ${d}`);
    }
  });

  it("every nav item in the dock draws at the one 1.75 stroke", () => {
    const dock = read("../src/shell/Dock.tsx");
    assert.match(icon, /export const navStroke = 1\.75;/);
    assert.match(icon, /strokeWidth\?: number/);
    const drawn = [...dock.matchAll(/<Icon id=\{d\.icon\}[^/]*\/>/g)].map(
      (m) => m[0],
    );
    assert.ok(drawn.length >= 5);
    for (const tag of drawn)
      assert.match(tag, /strokeWidth=\{navStroke\}/, tag);
  });
});
