import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { phoneSizes } from "@hum/tokens";
import { touchTarget } from "../src/shell/layout.ts";

const tab = readFileSync(
  new URL("../src/locations/AssetsTab.tsx", import.meta.url),
  "utf8",
);

describe("a location's and an asset's header (#258, Ink S1)", () => {
  it("starts each record's head afresh, so no photo or open path carries over", () => {
    const keys = [
      ...tab.matchAll(/<(LevelTitle|AssetHead)\s+key=\{([^}]+)\}/g),
    ].map((m) => [m[1], m[2]]);
    assert.deepEqual(keys, [
      ["AssetHead", "asset.id"],
      ["LevelTitle", "level.location.id"],
    ]);
  });

  it("keeps the app-wide sync state in the pinned bar (#257)", () => {
    const bar = tab.slice(
      tab.indexOf("function LevelBar("),
      tab.indexOf("function LevelTitle("),
    );
    const title = tab.slice(
      tab.indexOf("function LevelTitle("),
      tab.indexOf("function SearchBox("),
    );
    assert.equal([...bar.matchAll(/<BarPill\b/g)].length, 1);
    assert.match(title, /<View style=\{styles.metaRow\}>/);
    assert.doesNotMatch(title, /NoConnection|<BarPill\b/);
  });
});

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("phone polish (#372)", () => {
  it("gives Score criticality in the amber note the standard secondary", () => {
    const details = read("../src/assets/AssetDetails.tsx");
    assert.match(
      details,
      /<SecondaryAction\s+label=\{criticalityCopy\.scoreCriticality\}/,
    );
    const ui = read("../src/asset-types/ui.tsx");
    const action = ui.slice(ui.indexOf("export function SecondaryAction("));
    assert.match(action, /<ActionButton[\s\S]*?tone="secondary"\s+size="list"/);
    // The shared list button is a full touch target on both phones.
    assert.ok(phoneSizes.check.buttonHeight >= touchTarget.android.size);
  });

  it("gives the iOS toast one outlined action, the standard secondary", () => {
    const shell = read("../src/shell/PhoneShell.tsx");
    assert.match(
      shell,
      /buttonLook\(colors, scheme, "secondary", "default", motion\)/,
    );
    assert.match(
      shell,
      /ios && \{\s+backgroundColor: outline\.backgroundColor,\s+borderColor: outline\.borderColor,\s+borderWidth: outline\.borderWidth/,
    );
  });

  it("draws the person page's site codes alike for every site", () => {
    const person = read("../src/people/PersonScreen.tsx");
    assert.match(person, /<RecordTag code=\{site\.code\} \/>/);
    assert.doesNotMatch(person, /current=\{site\.id === siteId\}/);
    const web = read("../../web/src/people/PersonPage.tsx");
    assert.doesNotMatch(web, /is-strong/);
    assert.match(
      web,
      /<span className="site-tile" aria-hidden="true">\s*\{s\.code\}/,
    );
  });
});
