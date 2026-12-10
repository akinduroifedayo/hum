import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { spacing } from "@hum/tokens";
import { fabFade, fabListBottom } from "../src/shell/layout.ts";

// #505 (verifier on #831): on Android, Asset types' last row has to scroll
// clear of the `New asset type` button (16dp above it) and of the fade drawn
// behind it. The fade is a fixed height, so with a small bottom inset the old
// inset + 32 + FAB padding stopped the row inside the fade.

const insets = [0, 16, 24, 34, 39, 40, 48];
const fabs = [56, 60];

describe("an Android list scrolls clear of its FAB and fade (#505)", () => {
  for (const inset of insets)
    for (const fab of fabs)
      it(`${inset}dp inset, ${fab}dp FAB`, () => {
        const rowBottom = fabListBottom(inset, fab);
        const fabTop = inset + spacing.lg + fab;
        assert.ok(
          rowBottom >= fabFade,
          `row ends inside the fade: ${rowBottom}`,
        );
        assert.ok(
          rowBottom >= fabTop + spacing.lg,
          `row ends ${rowBottom - fabTop}dp above the FAB`,
        );
      });

  it("Asset types pads its list and sizes its fade from the shared rule", () => {
    const src = readFileSync(
      new URL("../src/asset-types/AssetTypesScreen.tsx", import.meta.url),
      "utf8",
    );
    assert.match(src, /fabListBottom\(bottomInset, fabHeight\)/);
    assert.match(src, /height: fabFade/);
  });
});
