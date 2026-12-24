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
      listEnd: 88,
    });
    assert.equal(addFadeOf(at)?.listEnd, 16 + layout.fabSize + 16);
  });

  it("stays off the gesture inset on Home when the bar isn't there", () => {
    const bare = addFadeOf({ ...at, barHeight: 0 });
    assert.equal(bare?.bottom, 24);
    assert.equal(bare?.listEnd, 24 + 88);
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
      /paddingBottom:\s*addFade\?\.listEnd \?\?\s*pageEnd - scrollEndInset \+ spacing\["3xl"\]/,
    );
  });

  // Android's tab bar is in line below the page, so counting its height again
  // left an empty band of that height above it (#1351).
  it("leaves room only for what covers the page's end", () => {
    const { pageEndOf } = layout;
    const page = { ...at, floating: 96 };
    assert.equal(pageEndOf(page), 88);
    assert.equal(pageEndOf({ ...page, add: false }), 16);
    assert.equal(pageEndOf({ ...page, barHeight: 0 }), 24 + 88);
    assert.equal(pageEndOf({ ...page, add: false, barHeight: 0 }), 24 + 16);
    assert.equal(pageEndOf({ ...page, platform: "ios" }), 96);
  });

  // Work orders and Stock put their add button in the bar. At large text the
  // page still stopped 88dp above the tabs for a button that was not there.
  it("keeps no room for an add button that is in the bar", () => {
    assert.match(
      shell,
      /const floatingAdd = register \|\| stockRoot \? null : add;/,
    );
    assert.match(shell, /: floatingAdd\s*\? fabClearance\s*: 0/);
    assert.match(shell, /\{floatingAdd && !purchaseVisible \? \(/);
    assert.equal(shell.match(/add: Boolean\(floatingAdd\)/g)?.length, 2);
    assert.doesNotMatch(shell, /Boolean\(add\)/);
  });

  // The request list has no margin of its own at large text, so it needs the
  // whole room or its last row stays under the bar or the button.
  it("gives the request list the whole room at every text size", () => {
    assert.match(shell, /bottom: pageEnd,\s*opened: requestOpen/);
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
