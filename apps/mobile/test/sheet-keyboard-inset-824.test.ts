import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  detentTopsOf,
  sheetKeyboardInsetOf,
  sheetPaddingOf,
} from "../src/shell/detent-sheet.ts";

// #824: from half, the first tap on Report a problem's field brought the
// keyboard up while the sheet was still half. The sheet padded its content
// by the whole keyboard at once, its scroll view shrank to nothing, and
// Android took focus off the field: typed keys went nowhere until a second
// tap. The padding now comes in as the sheet rises to full.

const sheet = readFileSync(
  new URL("../src/shell/DetentSheet.tsx", import.meta.url),
  "utf8",
);
// The Pixel 7: a 915dp window under a 24dp status bar, a 343dp keyboard.
const tops = detentTopsOf(915, 24);
const keyboard = 343;

describe("a detent sheet's keyboard padding follows its rise (#824)", () => {
  it("pads nothing at half, all of the keyboard at full, and in between as it rises", () => {
    assert.equal(sheetKeyboardInsetOf(tops.half, tops, keyboard), 0);
    assert.equal(sheetKeyboardInsetOf(tops.full, tops, keyboard), keyboard);
    const midway = (tops.half + tops.full) / 2;
    assert.equal(sheetKeyboardInsetOf(midway, tops, keyboard), keyboard / 2);
    // Below half (opening, or dragged down) it pads nothing.
    assert.equal(sheetKeyboardInsetOf(tops.closed, tops, keyboard), 0);
    // A window with no room between the detents pads it all.
    const flat = detentTopsOf(60, 47);
    assert.equal(sheetKeyboardInsetOf(flat.full, flat, keyboard), keyboard);
  });

  it("never squeezes the content below what the half or full sheet has", () => {
    const content = (top: number) =>
      tops.closed - top - sheetKeyboardInsetOf(top, tops, keyboard);
    const least = Math.min(content(tops.half), content(tops.full));
    for (let top = tops.full; top <= tops.closed; top += 1)
      if (top <= tops.half)
        assert.ok(content(top) >= least, `${content(top)} at ${top}`);
    assert.ok(least > 0);
  });

  it("pads on the UI thread from where the sheet's top is", () => {
    assert.match(
      sheet,
      /paddingBottom: sheetPaddingOf\(top\.get\(\), tops, keyboardInset, held\.get\(\)\)/,
    );
    // Without a held padding, it is the keyboard inset in step with the rise.
    assert.equal(sheetPaddingOf(tops.half, tops, 300, 0), 0);
    assert.equal(sheetPaddingOf(tops.full, tops, 300, 0), 300);
    assert.doesNotMatch(sheet, /\{ paddingBottom: keyboardInset \}/);
  });
});
