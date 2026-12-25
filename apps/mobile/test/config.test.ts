import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { resolveApiBaseUrl } from "../src/config.ts";

const { applyBackCompat } = createRequire(import.meta.url)(
  "../plugins/android-back-compat.cjs",
) as { applyBackCompat(source: string): string };

const { applyKeyboardEvents } = createRequire(import.meta.url)(
  "../plugins/android-keyboard-events.cjs",
) as { applyKeyboardEvents(source: string): string };

const mainActivity = `class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme);
    super.onCreate(null)
  }

  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              super.invokeDefaultOnBackPressed()
          }
          return
      }
      super.invokeDefaultOnBackPressed()
  }
}
`;

const functionSource = (source: string, header: string) => {
  const start = source.indexOf(header);
  assert.notEqual(start, -1, `no ${header}`);
  return source.slice(start, source.indexOf("\n  }\n", start));
};

describe("Android Back on Android 13 to 15", () => {
  it("keeps the native predictive Back gesture and adds the plugin", () => {
    const app = JSON.parse(
      fs.readFileSync(new URL("../app.json", import.meta.url), "utf8"),
    );
    assert.equal(app.expo.android.predictiveBackGestureEnabled, true);
    assert.ok(app.expo.plugins.includes("./plugins/android-back-compat.cjs"));
  });

  it("registers the callback after onCreate, on Android 13 to 15 only", () => {
    const onCreate = functionSource(
      applyBackCompat(mainActivity),
      "override fun onCreate",
    );
    assert.match(
      onCreate,
      /super\.onCreate\(null\)\n {4}if \(android\.os\.Build\.VERSION\.SDK_INT in 33\.\.35\) \{\n {6}onBackPressedDispatcher\.addCallback\(this, humBackCompat\)\n {4}\}$/,
    );
    assert.equal(applyBackCompat(mainActivity).split("addCallback(").length, 2);
  });

  it("hands Back to React Native with the callback off, so a refusal falls through", () => {
    const handle = functionSource(
      applyBackCompat(mainActivity),
      "override fun handleOnBackPressed",
    );
    assert.match(
      handle,
      /isEnabled = false\n\s+onBackPressed\(\)\n\s+isEnabled = true\n/,
    );
  });

  it("runs JavaScript's default Back with the callback off, through Expo's own default", () => {
    const out = applyBackCompat(mainActivity);
    assert.match(
      functionSource(out, "override fun invokeDefaultOnBackPressed"),
      /humBackCompat\.isEnabled = false\n\s+expoDefaultOnBackPressed\(\)\n\s+humBackCompat\.isEnabled = true$/,
    );
    const expo = functionSource(out, "private fun expoDefaultOnBackPressed");
    assert.match(expo, /moveTaskToBack\(false\)/);
    assert.match(expo, /super\.invokeDefaultOnBackPressed\(\)$/);
    assert.equal(
      out.split("override fun invokeDefaultOnBackPressed").length,
      2,
    );
  });

  it("changes nothing when prebuild runs it again", () => {
    const once = applyBackCompat(mainActivity);
    assert.equal(applyBackCompat(once), once);
  });

  it("refuses a template it can't patch", () => {
    assert.throws(
      () => applyBackCompat(mainActivity.replace("super.onCreate(null)", "")),
      /android-back-compat: MainActivity\.kt has no single "super\.onCreate\(null\)"/,
    );
  });
});

describe("the Android keyboard's events (#1363)", () => {
  it("asks for a layout when the keyboard's height changes", () => {
    const app = JSON.parse(
      fs.readFileSync(new URL("../app.json", import.meta.url), "utf8"),
    );
    assert.ok(
      app.expo.plugins.includes("./plugins/android-keyboard-events.cjs"),
    );
    const onCreate = applyKeyboardEvents(mainActivity);
    assert.match(
      onCreate,
      /super\.onCreate\(null\)[\s\S]*Type\.ime\(\)\)\.bottom\n\s+if \(height != keyboard\) \{\n\s+keyboard = height\n\s+requestLayout\(\)/,
    );
    assert.match(onCreate, /\.addView\(humKeyboardWatch, 0, 0\)/);
  });

  it("goes in once, in either order with the Back callback", () => {
    const once = applyKeyboardEvents(mainActivity);
    assert.equal(applyKeyboardEvents(once), once);
    for (const both of [
      applyKeyboardEvents(applyBackCompat(mainActivity)),
      applyBackCompat(once),
    ]) {
      assert.match(both, /addCallback\(this, humBackCompat\)/);
      assert.match(both, /addView\(humKeyboardWatch, 0, 0\)/);
    }
  });

  it("refuses a template it can't patch", () => {
    assert.throws(
      () => applyKeyboardEvents(""),
      /android-keyboard-events: MainActivity\.kt has no single/,
    );
  });
});

describe("resolveApiBaseUrl", () => {
  it("uses 127.0.0.1 on iOS", () => {
    assert.equal(resolveApiBaseUrl("ios", undefined), "http://127.0.0.1:4000");
  });

  it("uses the emulator host alias on Android", () => {
    assert.equal(
      resolveApiBaseUrl("android", undefined),
      "http://10.0.2.2:4000",
    );
  });

  it("prefers EXPO_PUBLIC_API_URL and drops a trailing slash", () => {
    assert.equal(
      resolveApiBaseUrl("android", "http://192.168.1.20:4000/"),
      "http://192.168.1.20:4000",
    );
  });
});
