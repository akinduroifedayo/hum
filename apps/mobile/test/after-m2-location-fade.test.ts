import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as layout from "../src/shell/layout.ts";

// After-M2 design review, A2: on the Pixel a location's rows read through
// beside and under `Flag equipment`. A location with an add button takes the
// rule an asset's page and Home have (DESIGN.md `53-27`): a 96dp fade from the
// navigation bar's top, and the list ending 88dp above the bar.

const shell = readFileSync(
  new URL("../src/shell/PhoneShell.tsx", import.meta.url),
  "utf8",
);
type Input = {
  platform: "ios" | "android";
  tab: string;
  add: boolean;
  large: boolean;
  barHeight: number;
  safeBottom: number;
};
const addFadeOf = layout.addFadeOf as (
  input: Input,
) => { bottom: number; height: number; listEnd: number } | null;
const barHeight = 104;
const location: Input = {
  platform: "android",
  tab: "assets",
  add: true,
  large: false,
  barHeight,
  safeBottom: 24,
};

describe("the fade under a location's add button (A2)", () => {
  it("draws from the navigation bar's top, the list ending 88dp above it", () => {
    assert.deepEqual(addFadeOf(location), {
      bottom: barHeight,
      height: 96,
      listEnd: 88,
    });
  });

  it("starts at the gesture inset with the Navigation Rail, as the button does", () => {
    assert.deepEqual(addFadeOf({ ...location, barHeight: 0 }), {
      bottom: 24,
      height: 96,
      listEnd: 24 + 88,
    });
  });

  it("draws only with a button, on Android, below the largest text", () => {
    assert.equal(addFadeOf({ ...location, add: false }), null);
    assert.equal(addFadeOf({ ...location, platform: "ios" }), null);
    assert.equal(addFadeOf({ ...location, large: true }), null);
  });

  it("is where the Assets list ends, whichever page it shows", () => {
    assert.match(shell, /const assetsBottom =\s*addFade\?\.listEnd \?\?/);
    assert.match(
      shell,
      /styles\.androidFab, \{ bottom: fabBottom \}\]\}>\s*\{floatingAdd\.icon === "flag" \|\| floatingAdd\.request \? \(\s*<ExtendedFab/,
    );
    assert.match(shell, /extendedFab: \{ height: fabSize,/);
  });
});
