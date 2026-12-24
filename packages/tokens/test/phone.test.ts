import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ContrastLevel,
  contrastRatio,
  contrastThreshold,
  humTheme,
  phoneSizes,
  phoneType,
  railKeyToCssToken,
  resolvedColors,
  type ThemeKey,
} from "../src/index.ts";

const schemes = ["light", "dark"] as const;

const contrast: {
  colours: ThemeKey[];
  on: ThemeKey[];
  level: ContrastLevel;
}[] = [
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

describe("the phone theme", () => {
  for (const scheme of schemes) {
    const colors = humTheme[scheme];

    it(`takes what sits on navy from the web rail in ${scheme}`, () => {
      for (const [key, token] of Object.entries(railKeyToCssToken))
        assert.equal(
          colors[key as ThemeKey],
          resolvedColors(scheme, "rail")[token],
          key,
        );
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
        phoneType[platform][role];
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
    assert.deepEqual(phoneSizes.recordBar, { ios: 48, android: 56 });
    assert.deepEqual(phoneSizes.target, { ios: 44, android: 48 });
    assert.deepEqual(phoneSizes.tabs.height, { ios: 44, android: 48 });
  });
});
