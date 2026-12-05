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

  it("puts No connection on its own line, never inside the meta line", () => {
    const title = tab.slice(
      tab.indexOf("function LevelTitle("),
      tab.indexOf("function SearchBox("),
    );
    const metaStart = title.indexOf("<View style={styles.metaRow}>");
    const metaEnd = title.indexOf("</View>", metaStart);
    assert.ok(metaStart > 0 && metaEnd > metaStart);
    assert.doesNotMatch(title.slice(metaStart, metaEnd), /NoConnection/);
    assert.match(
      title.slice(metaEnd),
      /^<\/View>\s*\{status\.connection === "offline" \? <NoConnection \/> : null\}/,
    );
  });
});
