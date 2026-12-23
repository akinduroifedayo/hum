import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ColorTokenName,
  type ContrastLevel,
  contrastRatio,
  contrastThreshold,
  humTheme,
  type NextPhoneColors,
  nextPhoneColors,
  nextPhoneSizes,
  nextPhoneType,
  resolvedColors,
  themeKeyToCssToken,
} from "../src/index.ts";

type Key = keyof NextPhoneColors;
const schemes = ["light", "dark"] as const;

// Where the keys that today's theme doesn't have come from in `tokens.ts`.
const added: Partial<Record<Key, readonly ["page" | "rail", ColorTokenName]>> =
  {
    link: ["page", "link-fg"],
    headerRule: ["page", "header-rule"],
    buttonOutline: ["page", "border-strong"],
    dataLimit: ["page", "data-limit"],
    railBg: ["page", "rail-bg"],
    railText: ["rail", "text-primary"],
    railTextQuiet: ["rail", "nav-fg"],
    railSelectedBg: ["rail", "tab-current-bg"],
    railSelectedText: ["rail", "tab-current-fg"],
    railLine: ["rail", "border-hairline"],
    railOutline: ["rail", "border-strong"],
  };

const contrast: { colours: Key[]; on: Key[]; level: ContrastLevel }[] = [
  {
    colours: [
      "textPrimary",
      "textSecondary",
      "textMuted",
      "link",
      "tabCurrentFg",
      "amberText",
      "clearText",
      "redlineText",
    ],
    on: ["canvas", "surface", "surfaceElevated", "focusBg"],
    level: "AA",
  },
  { colours: ["ctaPrimaryFg"], on: ["ctaPrimaryBg"], level: "AA" },
  // The locked button: grey, with words that still read.
  { colours: ["textSecondary"], on: ["skeleton"], level: "AA" },
  { colours: ["railText", "railTextQuiet"], on: ["railBg"], level: "AA" },
  { colours: ["railSelectedText"], on: ["railSelectedBg"], level: "AA" },
  // A field never sits on a selected row, whose fill drops its outline below 3:1.
  {
    colours: ["controlLine"],
    on: ["canvas", "surface", "surfaceElevated"],
    level: "AA-UI",
  },
];

describe("new look on phones", () => {
  for (const scheme of schemes) {
    const colors = nextPhoneColors(scheme);

    it(`takes every colour from tokens.ts in ${scheme}`, () => {
      for (const [key, token] of Object.entries(themeKeyToCssToken))
        assert.equal(
          colors[key as Key],
          resolvedColors(scheme, "page")[token],
          key,
        );
      for (const [key, [area, token]] of Object.entries(added))
        assert.equal(
          colors[key as Key],
          resolvedColors(scheme, area)[token],
          key,
        );
    });

    it(`has every key today's theme has in ${scheme}`, () => {
      for (const key of Object.keys(humTheme[scheme]))
        assert.equal(typeof colors[key as Key], "string", key);
    });

    it(`keeps text at 4.5:1 and field outlines at 3:1 in ${scheme}`, () => {
      for (const { colours, on, level } of contrast)
        for (const fg of colours)
          for (const bg of on) {
            const ratio = contrastRatio(colors[fg], colors[bg]);
            assert.ok(
              ratio >= contrastThreshold[level],
              `${fg} on ${bg} is ${ratio.toFixed(2)}:1`,
            );
          }
    });
  }

  it("takes DESIGN.md's title sizes", () => {
    const title = (
      platform: "ios" | "android",
      role: "listTitle" | "recordTitle",
    ) => {
      const { fontSize, lineHeight, fontWeight, letterSpacing } =
        nextPhoneType[platform][role];
      return [fontSize, lineHeight, fontWeight, letterSpacing?.toFixed(3)];
    };
    assert.deepEqual(title("ios", "listTitle"), [34, 40, "700", "-1.020"]);
    assert.deepEqual(title("android", "listTitle"), [26, 33, "700", "-0.780"]);
    assert.deepEqual(title("ios", "recordTitle"), [28, 33, "700", "-0.784"]);
    assert.deepEqual(title("android", "recordTitle"), [
      26,
      33,
      "700",
      "-0.728",
    ]);
  });

  it("gives each platform its own target and bar height", () => {
    assert.deepEqual(nextPhoneSizes.recordBar, { ios: 48, android: 56 });
    assert.deepEqual(nextPhoneSizes.target, { ios: 44, android: 48 });
    assert.deepEqual(nextPhoneSizes.tabs.height, { ios: 44, android: 48 });
  });
});
