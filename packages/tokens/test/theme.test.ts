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
  it("gives iOS and Android the same brand scale DESIGN.md names", () => {
    for (const platform of ["ios", "android"] as const) {
      assert.deepEqual(nativeTextStyle(platform, "title-page"), {
        fontSize: 25,
        fontWeight: "700",
        fontFamily: "Barlow Semi Condensed",
      });
      assert.deepEqual(nativeTextStyle(platform, "title-section"), {
        fontSize: 20,
        fontWeight: "700",
        fontFamily: "Barlow Semi Condensed",
      });
      assert.deepEqual(nativeTextStyle(platform, "row-title"), {
        fontSize: 16,
        fontWeight: "600",
        fontFamily: "Geist",
      });
      assert.deepEqual(nativeTextStyle(platform, "body"), {
        fontSize: 16,
        fontWeight: "400",
        fontFamily: "Geist",
      });
      assert.deepEqual(nativeTextStyle(platform, "meta"), {
        fontSize: 13,
        fontWeight: "500",
        fontFamily: "Geist",
      });
      assert.deepEqual(nativeTextStyle(platform, "pill"), {
        fontSize: 16,
        fontWeight: "600",
        fontFamily: "Geist",
      });
    }
  });

  it("gives root screens a large title", () => {
    assert.deepEqual(nativeTextStyle("ios", "large-title"), {
      fontSize: 39,
      fontWeight: "700",
      fontFamily: "Barlow Semi Condensed",
    });
    assert.equal(nativeTextStyle("android", "large-title").fontSize, 39);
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
