import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ColorTokenName,
  type ContrastLevel,
  contrastRatio,
  contrastThreshold,
  type PrimitiveName,
  primitives,
  resolvedColors,
  type Scheme,
} from "../src/index.ts";
import { designMd } from "./design-md.ts";

/** A token, or a primitive a component paints directly (`redline-fill`). */
type Colour = ColorTokenName | PrimitiveName;

interface Pair {
  row: string;
  scheme: Scheme;
  fg: Colour;
  bg: Colour;
  /** Ratio exactly as DESIGN.md states it. */
  stated: string;
  level: ContrastLevel;
  /** Opaque layer under a translucent `bg`. */
  backdrop?: ColorTokenName;
}

const pair = (
  scheme: Scheme,
  row: string,
  fg: Colour,
  bg: Colour,
  stated: string,
  level: ContrastLevel = "AA",
  backdrop?: ColorTokenName,
): Pair => ({ scheme, row, fg, bg, stated, level, backdrop });

const both = (
  row: string,
  fg: Colour,
  bg: Colour,
  light: string,
  dark: string,
  level: ContrastLevel = "AA",
  backdrop?: ColorTokenName,
): Pair[] => [
  pair("light", row, fg, bg, light, level, backdrop),
  pair("dark", row, fg, bg, dark, level, backdrop),
];

// Every ratio in the matrix, built from token names so a value change is caught.
const pairs: Pair[] = [
  ...both("--bg-ground w/ ink", "text-primary", "bg-ground", "14.60", "16.58"),
  ...both("--bg-dock w/ ink", "text-primary", "bg-dock", "14.60", "17.12"),
  ...both("--bg-inverse w/ white", "white", "bg-inverse", "18.08", "19.69"),
  ...both("--bg-tray w/ ink", "text-primary", "bg-tray", "14.60", "16.58"),
  ...both("--bg-sheet w/ ink", "text-primary", "bg-sheet", "15.80", "15.33"),
  ...both(
    "--bg-skeleton on ground",
    "bg-skeleton",
    "bg-ground",
    "1.23",
    "1.34",
    "skeleton",
  ),
  ...both(
    "--bg-skeleton on sheet",
    "bg-skeleton",
    "bg-sheet",
    "1.33",
    "1.24",
    "skeleton",
  ),
  ...both(
    "--bg-skeleton on elevated",
    "bg-skeleton",
    "bg-elevated",
    "1.28",
    "1.23",
    "skeleton",
  ),
  ...both(
    "--bg-elevated w/ ink",
    "text-primary",
    "bg-elevated",
    "15.13",
    "15.15",
  ),
  ...both(
    "--hold-panel-bg w/ ink",
    "text-primary",
    "hold-panel-bg",
    "14.60",
    "15.33",
  ),
  ...both(
    "--text-secondary on sheet",
    "text-secondary",
    "bg-sheet",
    "5.23",
    "8.70",
  ),
  ...both(
    "--text-secondary on tray",
    "text-secondary",
    "bg-tray",
    "4.84",
    "9.41",
  ),
  ...both("--text-muted on sheet", "text-muted", "bg-sheet", "5.23", "8.70"),
  ...both("--text-muted on tray", "text-muted", "bg-tray", "4.84", "9.41"),
  ...both(
    "--text-muted on elevated",
    "text-muted",
    "bg-elevated",
    "5.01",
    "8.60",
  ),
  ...both(
    "--border-control on sheet",
    "border-control",
    "bg-sheet",
    "3.96",
    "4.27",
    "AA-UI",
  ),
  ...both(
    "--border-control on tray",
    "border-control",
    "bg-tray",
    "3.66",
    "4.62",
    "AA-UI",
  ),
  ...both(
    "--border-control on elevated",
    "border-control",
    "bg-elevated",
    "3.79",
    "4.22",
    "AA-UI",
  ),
  ...both(
    "--focus-ring on sheet",
    "focus-ring",
    "bg-sheet",
    "6.59",
    "6.64",
    "AA-UI",
  ),
  pair(
    "light",
    "--focus-ring on its gap",
    "focus-ring",
    "focus-ring-gap",
    "5.89",
    "AA-UI",
  ),
  ...both(
    "--focus-ring-on-dock",
    "focus-ring-on-dock",
    "bg-dock",
    "6.09",
    "7.42",
    "AA-UI",
  ),
  ...both("--nav-fg on dock", "nav-fg", "bg-dock", "4.84", "9.72"),
  ...both(
    "--nav-current fg on bg",
    "nav-current-fg",
    "nav-current-bg",
    "6.59",
    "5.96",
  ),
  ...both(
    "--tab-current fg on bg",
    "tab-current-fg",
    "tab-current-bg",
    "5.70",
    "5.97",
    "AA",
    "bg-ground",
  ),
  ...both(
    "--signal-focus on sheet",
    "signal-focus",
    "bg-sheet",
    "6.59",
    "8.48",
  ),
  ...both(
    "--signal-focus on focus tint",
    "signal-focus",
    "signal-focus-bg",
    "5.70",
    "5.97",
  ),
  ...both(
    "--btn-primary fg on bg",
    "btn-primary-fg",
    "btn-primary-bg",
    "6.59",
    "6.59",
  ),
  pair(
    "light",
    "--signal-clear UI on sheet",
    "signal-clear",
    "bg-sheet",
    "5.17",
    "AA-UI",
  ),
  ...both(
    "--signal-clear-text on sheet",
    "signal-clear-text",
    "bg-sheet",
    "5.91",
    "9.57",
  ),
  ...both(
    "--signal-clear-text on tint",
    "signal-clear-text",
    "signal-clear-bg",
    "5.39",
    "8.62",
  ),
  pair(
    "light",
    "--signal-amber UI on sheet",
    "signal-amber",
    "bg-sheet",
    "5.68",
    "AA-UI",
  ),
  ...both(
    "--signal-amber UI on hold panel",
    "signal-amber",
    "hold-panel-bg",
    "5.25",
    "9.78",
    "AA-UI",
  ),
  ...both(
    "--signal-amber-text on sheet",
    "signal-amber-text",
    "bg-sheet",
    "5.68",
    "9.78",
  ),
  ...both(
    "--signal-amber-text on tint",
    "signal-amber-text",
    "signal-amber-bg",
    "5.19",
    "8.81",
  ),
  pair(
    "light",
    "--signal-redline UI on sheet",
    "signal-redline",
    "bg-sheet",
    "4.75",
    "AA-UI",
  ),
  ...both(
    "--signal-redline-text on sheet",
    "signal-redline-text",
    "bg-sheet",
    "6.60",
    "8.97",
  ),
  ...both(
    "--signal-redline-text on tint",
    "signal-redline-text",
    "signal-redline-bg",
    "5.84",
    "8.36",
  ),
  ...both("Destructive label", "white", "redline-fill", "4.75", "4.75"),
];

const resolved = {
  light: resolvedColors("light"),
  dark: resolvedColors("dark"),
};
const colour = (scheme: Scheme, name: Colour) =>
  name in primitives
    ? primitives[name as PrimitiveName]
    : resolved[scheme][name as ColorTokenName];

describe("DESIGN.md contrast matrix", () => {
  const matrix = designMd.slice(
    designMd.indexOf("### Verified WCAG Contrast Matrix"),
    designMd.indexOf("### Three-Layer Token Implementation"),
  );

  it("covers every ratio the matrix states", () => {
    const statedInDoc = [...matrix.matchAll(/`(\d+\.\d\d):1/g)].map(
      (m) => m[1],
    );
    assert.equal(statedInDoc.length, 72);
    assert.deepEqual(
      [...statedInDoc].sort(),
      pairs.map((p) => p.stated).sort(),
    );
  });

  for (const pair of pairs) {
    it(`${pair.scheme} ${pair.row}: ${pair.stated}:1 meets ${pair.level}`, () => {
      const ratio = contrastRatio(
        colour(pair.scheme, pair.fg),
        colour(pair.scheme, pair.bg),
        pair.backdrop && colour(pair.scheme, pair.backdrop),
      );
      assert.equal(ratio.toFixed(2), pair.stated, `computed ${ratio}`);
      assert.ok(ratio >= contrastThreshold[pair.level], `below ${pair.level}`);
    });
  }
});

describe("contrastRatio", () => {
  it("is 21:1 for black on white and 1:1 for equal colours", () => {
    assert.equal(contrastRatio("#000000", "#FFFFFF").toFixed(2), "21.00");
    assert.equal(contrastRatio("#14161C", "#14161C"), 1);
  });

  it("needs a backdrop for a translucent background", () => {
    assert.throws(() => contrastRatio("#FFFFFF", "rgba(0, 0, 0, 0.5)"));
  });
});
