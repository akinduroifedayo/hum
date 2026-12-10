import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  displayTitleCap,
  humTheme,
  type NativeTypeRole,
  nativeTextStyle,
  nativeTitleMaxScale,
  nativeType,
  resolvedColors,
  themeForScheme,
  themeKeyToCssToken,
} from "../src/index.ts";
import { designMd } from "./design-md.ts";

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
  const barlow = "Barlow Semi Condensed";
  const expected = {
    ios: {
      "large-title": [38, "700", barlow],
      "title-page": [28, "700", barlow],
      "title-section": [17, "600", "Geist"],
      "row-title": [16, "600", "Geist"],
      body: [15, "400", "Geist"],
      meta: [13, "500", "Geist"],
      pill: [13, "600", "Geist"],
    },
    android: {
      "large-title": [36, "700", barlow],
      "title-page": [26, "700", barlow],
      "title-section": [16, "600", "Geist"],
      "row-title": [16, "600", "Geist"],
      body: [15, "400", "Geist"],
      meta: [12, "500", "Geist"],
      pill: [12, "600", "Geist"],
    },
  } as const;

  it("uses DESIGN.md's sizes per platform, Barlow on titles only", () => {
    for (const platform of ["ios", "android"] as const) {
      for (const [role, [fontSize, fontWeight, fontFamily]] of Object.entries(
        expected[platform],
      )) {
        const s = nativeTextStyle(
          platform,
          role as keyof (typeof expected)["ios"],
        );
        assert.deepEqual(
          [s.fontSize, s.fontWeight, s.fontFamily],
          [fontSize, fontWeight, fontFamily],
          `${platform} ${role}`,
        );
      }
    }
  });

  it("keeps the Field Text Floor: body 15 and meta 12 or more", () => {
    for (const platform of ["ios", "android"] as const) {
      assert.ok(nativeTextStyle(platform, "body").fontSize >= 15, platform);
      assert.ok(nativeTextStyle(platform, "meta").fontSize >= 12, platform);
    }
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

  it("gives pills tabular figures and keeps titles, body and meta proportional (#817)", () => {
    for (const platform of ["ios", "android"] as const) {
      assert.deepEqual(nativeTextStyle(platform, "pill").fontVariant, [
        "tabular-nums",
      ]);
      for (const role of [
        "large-title",
        "title-page",
        "title-section",
        "row-title",
        "body",
        "body-large",
        "meta",
      ] as const)
        assert.equal(
          nativeTextStyle(platform, role).fontVariant,
          undefined,
          `${platform} ${role}`,
        );
    }
  });
});

describe("nativeTitleMaxScale (DESIGN.md Display Title Cap, #817)", () => {
  const platforms = ["ios", "android"] as const;

  it("stops each Barlow title at displayTitleCap: the multiplier is cap ÷ base", () => {
    for (const platform of platforms)
      for (const role of Object.keys(
        nativeType[platform],
      ) as NativeTypeRole[]) {
        const style = nativeTextStyle(platform, role);
        const max = nativeTitleMaxScale(platform, role);
        if (style.fontFamily !== "Barlow Semi Condensed") {
          assert.equal(max, undefined, `${platform} ${role} keeps scaling`);
          continue;
        }
        assert.ok(max !== undefined && max > 1, `${platform} ${role}`);
        assert.equal(max, displayTitleCap / style.fontSize);
        assert.ok(
          Math.abs(style.fontSize * max - displayTitleCap) < 1e-9,
          `${platform} ${role} reaches ${displayTitleCap}`,
        );
      }
  });

  it("matches the multipliers DESIGN.md names for each base size", () => {
    const rule = designMd.slice(
      designMd.indexOf("**The Display Title Cap"),
      designMd.indexOf("**The Field Text Floor"),
    );
    assert.match(rule, new RegExp(`stop growing at \`${displayTitleCap}px\``));
    const named = [...rule.matchAll(/`(\d+)(pt|sp)` → `([\d.]+)`/g)];
    assert.equal(named.length, 4);
    for (const [, base, unit, value] of named) {
      const platform = unit === "pt" ? "ios" : "android";
      const role = (Object.keys(nativeType[platform]) as NativeTypeRole[]).find(
        (r) => nativeType[platform][r].size === Number(base),
      );
      assert.ok(role, `${platform} has a ${base} role`);
      const max = nativeTitleMaxScale(platform, role);
      assert.equal(
        Math.round((max ?? 0) * 100) / 100,
        Number(value),
        `${platform} ${role}`,
      );
    }
  });
});
