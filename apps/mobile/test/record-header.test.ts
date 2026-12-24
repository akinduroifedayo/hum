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
  it("both draw their meta line through the one LevelTitle", () => {
    const keys = [...tab.matchAll(/<LevelTitle\s+key=\{([^}]+)\}/g)].map(
      (m) => m[1],
    );
    assert.deepEqual(keys, ["asset.id", "level.location.id"]);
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
  it("puts Choose/Change main photo on the content margin, with the 16pt image icon, in ink 600", () => {
    const pick = tab.slice(
      tab.indexOf("assetCopy.changeMainPhoto"),
      tab.indexOf("<OpenedLabel"),
    );
    assert.match(pick, /styles\.photoPick/);
    assert.match(pick, /minHeight: touchTarget\[platform\]\.size/);
    assert.match(
      pick,
      /<Icon name="image" size=\{16\} color=\{colors\.textPrimary\} \/>/,
    );
    assert.match(
      pick,
      /color=\{colors\.textPrimary\}\s+style=\{styles\.strong\}/,
    );
    const style = tab.slice(tab.indexOf("  photoPick: {"));
    assert.match(
      style.slice(0, style.indexOf("},")),
      /marginHorizontal: screenMargin/,
    );
  });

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

  it("draws the person page's site badge as the hairline tile for every site", () => {
    const person = read("../src/people/PersonScreen.tsx");
    assert.match(
      person,
      /<CodeTile code=\{site\.code\} current=\{false\} hairline \/>/,
    );
    const tile = read("../src/people/ui.tsx");
    assert.match(tile, /hairline && \{ borderColor: colors\.hairline \}/);
    assert.doesNotMatch(person, /current=\{site\.id === siteId\}/);
    const web = read("../../web/src/people/PersonPage.tsx");
    assert.doesNotMatch(web, /is-strong/);
    assert.match(
      web,
      /<span className="site-tile" aria-hidden="true">\s*\{s\.code\}/,
    );
  });
});
