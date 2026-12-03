import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  humTheme,
  nativeTextStyle,
  resolvedColors,
  themeForScheme,
  themeKeyToCssToken,
} from "../src/index.ts";

describe("humTheme", () => {
  it("takes every value from the same token as the web CSS", () => {
    for (const scheme of ["light", "dark"] as const) {
      const css = resolvedColors(scheme);
      for (const [key, token] of Object.entries(themeKeyToCssToken)) {
        assert.equal(
          humTheme[scheme][key as keyof typeof themeKeyToCssToken],
          css[token],
        );
      }
    }
  });

  it("follows the system appearance and falls back to light when unknown", () => {
    assert.equal(themeForScheme("dark"), humTheme.dark);
    assert.equal(themeForScheme("light"), humTheme.light);
    assert.equal(themeForScheme(null), humTheme.light);
    assert.equal(themeForScheme(undefined), humTheme.light);
  });
});

describe("nativeTextStyle", () => {
  it("maps roles to the iOS and Android sizes DESIGN.md names", () => {
    assert.deepEqual(nativeTextStyle("ios", "title-section"), {
      fontSize: 17,
      fontWeight: "600",
    });
    assert.deepEqual(nativeTextStyle("android", "title-page"), {
      fontSize: 22,
      fontWeight: "600",
    });
    assert.deepEqual(nativeTextStyle("android", "body"), {
      fontSize: 14,
      fontWeight: "400",
    });
    assert.deepEqual(nativeTextStyle("ios", "meta"), {
      fontSize: 12,
      fontWeight: "500",
    });
  });

  it("gives root screens a large title", () => {
    assert.equal(nativeTextStyle("ios", "large-title").fontSize, 34);
    assert.equal(nativeTextStyle("android", "large-title").fontSize, 28);
  });

  it("renders telemetry in mono with tabular figures", () => {
    const s = nativeTextStyle("ios", "telemetry");
    assert.deepEqual(s.fontVariant, ["tabular-nums"]);
    assert.equal(s.fontFamily, "Menlo");
    assert.equal(
      nativeTextStyle("android", "telemetry").fontFamily,
      "monospace",
    );
  });
});
