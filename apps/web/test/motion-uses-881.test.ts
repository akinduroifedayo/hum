import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseCurve, parseSeconds, shouldDismiss } from "../src/ui/settle.ts";

// #881: Ife approved two Motion uses (DESIGN.md › Component sources › Motion
// (the library)): drag to dismiss a bottom sheet, and swipe a toast away.
// The release rule and token reading are pure; the wiring is pinned from
// the parts' source (there is no DOM in these tests).

const read = (name: string) =>
  readFileSync(new URL(`../src/ui/${name}`, import.meta.url), "utf8");
const modal = read("modal.tsx");
const drawer = read("drawer.tsx");
const sheet = read("sheet-drag.tsx");
const toast = read("toast.tsx");

describe("the release rule (#881 Motion uses 1 and 2)", () => {
  it("dismisses past a third of the size", () => {
    assert.equal(shouldDismiss(101, 300, 0), true);
    assert.equal(shouldDismiss(100, 300, 0), false);
  });

  it("dismisses a flick faster than 500px/s", () => {
    assert.equal(shouldDismiss(10, 300, 501), true);
    assert.equal(shouldDismiss(10, 300, 500), false);
  });

  it("reads Settle tokens, reduced motion's 0ms included", () => {
    assert.equal(parseSeconds(" 240ms"), 0.24);
    assert.equal(parseSeconds("0.2s"), 0.2);
    assert.equal(parseSeconds("0ms"), 0);
    assert.equal(parseSeconds(""), 0);
    assert.deepEqual(
      parseCurve("cubic-bezier(0.32, 0.72, 0, 1)"),
      [0.32, 0.72, 0, 1],
    );
    assert.deepEqual(parseCurve("ease"), [0.23, 1, 0.32, 1]);
  });
});

describe("drag to dismiss a bottom sheet (#881 Motion use 1)", () => {
  it("drags the confirmation sheet below 768px only", () => {
    assert.match(modal, /const NARROW = "\(width < 48rem\)";/);
    assert.match(
      modal,
      /variant === "confirmation" \? \(\s*<SheetDrag when=\{NARROW\} isBusy=\{isBusy\}>/,
    );
  });

  it("drags Drawer's bottom placement, never the side sheet", () => {
    assert.match(
      drawer,
      /placement === "bottom" \? \(\s*<SheetDrag isBusy=\{isBusy\}>/,
    );
    assert.doesNotMatch(drawer, /not approved/);
  });

  it("drags down only, 1:1, with no glide, from the grabber and header", () => {
    assert.match(sheet, /drag=\{active \? "y" : false\}/);
    assert.match(sheet, /dragListener=\{false\}/);
    assert.match(sheet, /dragConstraints=\{\{ top: 0 \}\}/);
    assert.match(sheet, /dragMomentum=\{false\}/);
    assert.match(modal, /onPointerDown=\{drag\.grab\}/);
    assert.match(sheet, /grab: active \? grab : undefined/);
  });

  it("closes the way Esc does and returns on the drawer's exit timing", () => {
    assert.match(sheet, /state\?\.close\(\);/);
    assert.match(sheet, /settleSeconds\("--duration-drawer-exit"\)/);
    assert.match(sheet, /settleCurve\("--ease-drawer"\)/);
  });

  it("draws the grabber: 36 × 4, 2px radius, --border-strong, 8px down", () => {
    const [, grabber = ""] = /grabber:\s*"([^"]+)"/.exec(sheet) ?? [];
    for (const name of "mx-auto mt-2 h-1 w-9 rounded-[2px] bg-strong".split(
      " ",
    ))
      assert.ok(grabber.split(" ").includes(name), name);
    assert.match(modal, /aria-hidden="true"\s+data-sheet-grabber=""/);
  });
});

describe("swipe a toast away (#881 Motion use 2)", () => {
  it("swipes sideways with no glide and lets a vertical touch scroll", () => {
    assert.match(toast, /drag="x"/);
    assert.match(toast, /dragMomentum=\{false\}/);
    assert.match(toast, /swipe: "touch-pan-y"/);
  });

  it("carries on and fades on the morph exit, then closes like Dismiss", () => {
    assert.match(toast, /settleSeconds\("--duration-morph-exit"\)/);
    assert.match(
      toast,
      /animate\(x, direction \* width, exit\)\.then\(onGone\)/,
    );
    assert.match(toast, /<SwipeCard onGone=\{close\}>/);
  });

  it("holds the countdown while a finger is on it", () => {
    assert.match(toast, /state\.pauseAll\(\)/);
    assert.match(toast, /state\.resumeAll\(\)/);
  });

  it("keeps one toast at a time", () => {
    assert.match(toast, /maxVisibleToasts: 1/);
    assert.match(toast, /queue\.clear\(\);/);
  });
});
