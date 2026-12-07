import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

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
