import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #824, #505 D5: Reanimated 4 and Gesture Handler run the phone's four
// approved gestures (DESIGN.md › Phone gestures). They follow SDK 58 (`expo
// install`), live in apps/mobile only, and the app has one gesture root.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("gesture dependencies (#824)", () => {
  it("pins Reanimated, Worklets and Gesture Handler at the SDK 58 line", () => {
    const mobile = JSON.parse(read("../package.json"));
    assert.equal(mobile.dependencies["react-native-reanimated"], "4.7.1");
    assert.equal(mobile.dependencies["react-native-worklets"], "0.13.0");
    assert.equal(mobile.dependencies["react-native-gesture-handler"], "~3.3.0");
    for (const other of ["../../../package.json", "../../web/package.json"]) {
      const pkg = JSON.parse(read(other));
      const all = { ...pkg.dependencies, ...pkg.devDependencies };
      for (const name of [
        "react-native-reanimated",
        "react-native-worklets",
        "react-native-gesture-handler",
      ]) {
        assert.equal(all[name], undefined, `${other} has ${name}`);
      }
    }
  });

  it("wraps the app in one GestureHandlerRootView", () => {
    const app = read("../App.tsx");
    assert.match(app, /<GestureHandlerRootView style=\{\{ flex: 1 \}\}>/);
    // babel-preset-expo adds the Worklets plugin itself once it's installed.
    assert.throws(() => read("../babel.config.js"));
  });
});
