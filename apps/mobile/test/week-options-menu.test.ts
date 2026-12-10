import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #175 iPhone batch 9 item 1 and #433 item 2: DESIGN.md › Planner's week ›
// "A week options menu (iOS pull-down, Android overflow)", whose items keep
// the header's icons (`lock` for the lock actions, `history` for Schedule
// changes). iOS draws it with @expo/ui's SwiftUI Menu (Ife, 2026-12-09, "Yes,
// add @expo/ui", apps/mobile only).

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const ios = new URL("../src/work-orders/week-options.ios.tsx", import.meta.url);

describe("iOS week options pull-down (#175, #433)", () => {
  it("pins @expo/ui at the SDK 58 line, in apps/mobile only", () => {
    const mobile = JSON.parse(read("../package.json"));
    assert.equal(mobile.dependencies["@expo/ui"], "~58.1.1");
    // Android never imports it (week-options.tsx is null there), so it isn't
    // linked into the Android build either.
    assert.deepEqual(mobile.expo?.autolinking?.android?.exclude, ["@expo/ui"]);
    for (const other of ["../../../package.json", "../../web/package.json"]) {
      const pkg = JSON.parse(read(other));
      assert.equal(
        { ...pkg.dependencies, ...pkg.devDependencies }["@expo/ui"],
        undefined,
        `${other} has @expo/ui`,
      );
    }
  });

  it("is a SwiftUI Menu anchored to the More button, not an action sheet", () => {
    assert.ok(existsSync(ios), "week-options.ios.tsx");
    const src = readFileSync(ios, "utf8");
    assert.doesNotMatch(src, /ActionSheetIOS/);
    assert.match(src, /from "@expo\/ui\/swift-ui"/);
    assert.match(src, /<Menu\b/);
    // The label is the whole trigger: no button chrome, no chevron.
    assert.match(src, /menuStyle\("button"\)/);
    assert.match(src, /buttonStyle\("plain"\)/);
    assert.match(src, /menuIndicator\("hidden"\)/);
    assert.match(src, /accessibilityLabel\(label\)/);
  });

  it("keeps the header's icons on its items: lock for the lock actions, history for Schedule changes", () => {
    const src = readFileSync(ios, "utf8");
    assert.match(src, /lock: "lock"/);
    assert.match(src, /unlock: "lock"/);
    assert.match(src, /changes: "clock\.arrow\.circlepath"/);
    assert.match(src, /systemImage=\{symbol\[option\.id\]\}/);
  });

  it("shows Drafting… disabled and the offline note as the menu's section title", () => {
    const src = readFileSync(ios, "utf8");
    assert.match(src, /disabled\(option\.disabled === true\)/);
    assert.match(src, /<Section title=\{note\}>/);
  });

  it("no longer opens a sheet from a tap on iOS: the hook only opens Android's sheet", () => {
    const hook = read("../src/work-orders/useWeekControls.ts");
    assert.doesNotMatch(hook, /showWeekOptions/);
    assert.equal(
      existsSync(
        new URL("../src/work-orders/week-options.ios.ts", import.meta.url),
      ),
      false,
    );
  });

  it("pairs the iOS file with a .tsx default, so Metro picks the iOS file on iOS", () => {
    // Metro tries .ios.ts, .native.ts, .ts before any .tsx, so a default
    // week-options.ts would shadow week-options.ios.tsx on iPhones.
    const at = (name: string) =>
      existsSync(new URL(`../src/work-orders/${name}`, import.meta.url));
    assert.equal(at("week-options.ts"), false, "no week-options.ts");
    assert.equal(at("week-options.tsx"), true, "week-options.tsx");
  });
});
