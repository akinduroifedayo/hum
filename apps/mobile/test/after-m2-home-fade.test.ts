import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as layout from "../src/shell/layout.ts";

// After-M2 design review, P9: on the Pixel's Home the add button sat over row
// text in Later today. Home takes the rule Android's asset page has (DESIGN.md
// `53-27`): rows pass under a 96dp fade that starts at the navigation bar's
// top, and the scroll ends 88dp above the bar.

const shell = readFileSync(
  new URL("../src/shell/PhoneShell.tsx", import.meta.url),
  "utf8",
);
const barHeight = 104;
const at = {
  platform: "android",
  tab: "home",
  add: true,
  large: false,
  barHeight,
  safeBottom: 24,
} as const;
const { addFadeOf } = layout;

describe("the fade under Android's add button (P9)", () => {
  it("draws on Home, above the navigation bar, with the list ending 88dp above it", () => {
    assert.deepEqual(addFadeOf(at), {
      bottom: barHeight,
      height: 96,
      listEnd: barHeight + 88,
    });
    assert.equal(addFadeOf(at)?.listEnd, barHeight + 16 + layout.fabSize + 16);
  });

  it("stays off the gesture inset on Home when the bar isn't there", () => {
    assert.equal(addFadeOf({ ...at, barHeight: 0 })?.bottom, 24);
  });

  it("draws only while the add button shows", () => {
    assert.equal(addFadeOf({ ...at, add: false }), null);
  });

  it("keeps the asset page's fade, and only Home and Assets have one", () => {
    assert.deepEqual(addFadeOf({ ...at, tab: "assets" }), addFadeOf(at));
    for (const tab of ["work", "inbox", "more", "requests"] as const)
      assert.equal(addFadeOf({ ...at, tab }), null);
  });

  it("leaves iOS and large text as they were", () => {
    assert.equal(addFadeOf({ ...at, platform: "ios" }), null);
    assert.equal(addFadeOf({ ...at, large: true }), null);
  });

  it("is what the shell draws, and where Home's scroll ends", () => {
    // A request has its own bar and no tabs, so it has no fade either (#1358).
    assert.match(
      shell,
      /const bottomFade = inboxRequest\s*\? null\s*: ios\s*\? large\s*\? null/,
    );
    assert.match(shell, /: addFade;/);
    assert.match(
      shell,
      /\{ bottom: bottomFade\.bottom, height: bottomFade\.height \}/,
    );
    assert.match(
      shell,
      /paddingBottom:\s*addFade\?\.listEnd \?\?\s*messagesBottom - scrollEndInset \+ spacing\["3xl"\]/,
    );
  });

  // The iPhone fade grows once the floating bar is measured. react-native-svg
  // keeps a shape sized "100%" at the size it first drew, so rows showed below
  // the bar.
  it("gives the faded shape its height in points, so it grows with the bar", () => {
    const start = shell.indexOf("{bottomFade ? (");
    const fade = shell.slice(start, shell.indexOf("</Svg>", start));
    assert.match(fade, /<Rect[^>]*height=\{bottomFade\.height\}/);
    assert.doesNotMatch(fade, /height="100%"/);
  });
});
