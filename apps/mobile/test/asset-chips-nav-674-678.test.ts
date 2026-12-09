import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #674: asset state chips keep their icons, and Not scored gets its amber
// triangle with a question mark (DESIGN.md › Asset state pill, Criticality
// chip). #678: the tab bar draws Assets and Parts from brand/icons and every
// tab at the one 1.75 stroke (Core Primitives › Navigation icons).

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("asset state chips keep their icons (#674)", () => {
  const details = read("../src/assets/AssetDetails.tsx");

  it("draws the asset state with the state pill, not a word-only Tag", () => {
    assert.doesNotMatch(details, /<Tag label=\{assetStateLabels/);
    assert.match(details, /<AssetStatePill state=\{asset\.state\} \/>/);
  });

  it("mirrors the web icon map (power, pause circle, box, archive)", () => {
    const pill = read("../src/assets/AssetStatePill.tsx");
    assert.match(pill, /in_service: "power"/);
    assert.match(pill, /out_of_service: "pause-circle"/);
    assert.match(pill, /in_storage: "cube"/);
    assert.match(pill, /retired: "archive"/);
    assert.match(pill, /size=\{13\}/);
    assert.match(pill, /borderRadius: radius\.sm/);
    assert.match(pill, /minHeight: 26/);
  });

  it("draws power and pause-circle from the web icon paths", () => {
    const icons = read("../src/shell/icons.tsx");
    const web = read("../../web/src/shell/Icon.tsx");
    assert.ok(web.includes('d="M12 3v8M6.5 6a8 8 0 1 0 11 0"'));
    assert.match(icons, /power: \{[^}]*"M12 3v8M6\.5 6a8 8 0 1 0 11 0"/);
    assert.match(
      icons,
      /"pause-circle": \{\s*shapes: \[\s*\{ circle: \[12, 12, 9\] \},\s*\{ d: "M9\.5 9v6M14\.5 9v6" \}/,
    );
  });
});

describe("Not scored carries the amber triangle and question mark (#674)", () => {
  it("the phone CritChip draws the not-scored icon at 14", () => {
    const ui = read("../src/asset-types/ui.tsx");
    const chip = ui.slice(
      ui.indexOf("export function CritChip("),
      ui.indexOf("export function Tag("),
    );
    assert.match(
      chip,
      /<Icon\s+name="not-scored"\s+size=\{14\}\s+color=\{colors\.amberText\}/,
    );
  });

  it("draws the same triangle and question mark as the web icon", () => {
    const icons = read("../src/shell/icons.tsx");
    const web = read("../../web/src/shell/Icon.tsx");
    const tri =
      "M10.3 4.4 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z";
    const mark =
      "M10 10.25a2 2 0 1 1 2.75 1.85c-.5.2-.75.6-.75 1.15v.5M12 17v.01";
    const block = icons.slice(icons.indexOf('"not-scored": {'));
    assert.ok(block.startsWith('"not-scored": {'), "phone not-scored glyph");
    assert.ok(block.slice(0, 400).includes(tri));
    assert.ok(block.slice(0, 400).includes(mark));
    const webBlock = web.slice(web.indexOf('"not-scored": ('));
    assert.ok(webBlock.startsWith('"not-scored": ('), "web not-scored icon");
    assert.ok(webBlock.slice(0, 400).includes(tri));
    assert.ok(webBlock.slice(0, 400).includes(mark));
  });
});

describe("tab bar icons come from brand/icons at 1.75 (#678)", () => {
  const shell = read("../src/shell/PhoneShell.tsx");
  const brand = read("../src/shell/brand-icons.ts");

  it("Assets is asset.svg and Parts is part.svg", () => {
    assert.match(shell, /assets: "asset",/);
    assert.match(shell, /parts: "part",/);
    assert.match(brand, /\n {2}asset: \{/);
    assert.match(brand, /\n {2}part: \{/);
  });

  it("the Parts hexagon keeps the brand centre circle", () => {
    const part = brand.slice(brand.indexOf("\n  part: {"));
    assert.match(part.slice(0, 200), /\{ circle: \[12, 12, 3\] \}/);
  });

  it("every tab draws at the one nav stroke", () => {
    assert.match(shell, /export const navStroke = 1\.75;/);
    assert.match(
      shell,
      /<Icon\s+name=\{tabIcons\[tab\.id\]\}\s+color=\{color\}\s+strokeWidth=\{navStroke\}/,
    );
  });
});
