import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ColorTokenName,
  type ContrastLevel,
  contrastRatio,
  contrastThreshold,
  primitives,
  resolvedColors,
  type Scheme,
} from "../src/index.ts";
import { designMd } from "./design-md.ts";

interface Pair {
  row: string;
  scheme: Scheme;
  fg: ColorTokenName | "white";
  bg: ColorTokenName;
  /** Ratio exactly as DESIGN.md states it. */
  stated: string;
  level: ContrastLevel;
  /** Opaque layer under a translucent `bg`. */
  backdrop?: ColorTokenName;
}

const pair = (
  scheme: Scheme,
  row: string,
  fg: Pair["fg"],
  bg: ColorTokenName,
  stated: string,
  level: ContrastLevel = "AA",
  backdrop?: ColorTokenName,
): Pair => ({ scheme, row, fg, bg, stated, level, backdrop });

const both = (
  row: string,
  fg: Pair["fg"],
  bg: ColorTokenName,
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
  ...both("--bg-ground w/ ink", "text-primary", "bg-ground", "16.66", "17.67"),
  ...both("--bg-dock w/ white", "white", "bg-dock", "18.59", "19.45"),
  ...both("--bg-tray w/ ink", "text-primary", "bg-tray", "16.76", "17.67"),
  ...both("--bg-sheet w/ ink", "text-primary", "bg-sheet", "18.59", "16.00"),
  ...both(
    "--bg-skeleton on ground",
    "bg-skeleton",
    "bg-ground",
    "1.11",
    "1.22",
    "skeleton",
  ),
  ...both(
    "--bg-skeleton on sheet",
    "bg-skeleton",
    "bg-sheet",
    "1.24",
    "1.10",
    "skeleton",
  ),
  ...both(
    "--bg-elevated w/ ink",
    "text-primary",
    "bg-elevated",
    "17.65",
    "14.50",
  ),
  ...both(
    "--hold-panel-bg w/ ink",
    "text-primary",
    "hold-panel-bg",
    "16.62",
    "14.50",
  ),
  ...both(
    "--text-secondary on sheet",
    "text-secondary",
    "bg-sheet",
    "7.56",
    "11.95",
  ),
  ...both(
    "--text-secondary on tray",
    "text-secondary",
    "bg-tray",
    "6.81",
    "13.20",
  ),
  ...both("--text-muted on sheet", "text-muted", "bg-sheet", "6.15", "6.93"),
  ...both("--text-muted on tray", "text-muted", "bg-tray", "5.55", "7.66"),
  ...both(
    "--text-muted on elevated",
    "text-muted",
    "bg-elevated",
    "5.84",
    "6.28",
  ),
  ...both(
    "--border-control on sheet",
    "border-control",
    "bg-sheet",
    "3.94",
    "4.13",
    "AA-UI",
  ),
  ...both(
    "--border-control on tray",
    "border-control",
    "bg-tray",
    "3.55",
    "4.56",
    "AA-UI",
  ),
  ...both(
    "--focus-ring on sheet",
    "focus-ring",
    "bg-sheet",
    "17.99",
    "6.92",
    "AA-UI",
  ),
  pair(
    "light",
    "--focus-ring on its gap",
    "focus-ring",
    "focus-ring-gap",
    "16.08",
    "AA-UI",
  ),
  ...both(
    "--focus-ring-on-dock",
    "focus-ring-on-dock",
    "bg-dock",
    "7.31",
    "7.65",
    "AA-UI",
  ),
  ...both("--nav-fg on dock", "nav-fg", "bg-dock", "7.95", "8.31"),
  ...both(
    "--nav-current fg on bg",
    "nav-current-fg",
    "nav-current-bg",
    "11.11",
    "9.03",
  ),
  ...both(
    "--tab-current fg on bg",
    "tab-current-fg",
    "tab-current-bg",
    "8.05",
    "8.86",
    "AA",
    "bg-ground",
  ),
  ...both(
    "--signal-focus on sheet",
    "signal-focus",
    "bg-sheet",
    "6.70",
    "6.92",
  ),
  pair(
    "dark",
    "--signal-focus on focus tint",
    "signal-focus",
    "signal-focus-bg",
    "5.78",
  ),
  ...both(
    "--btn-primary fg on bg",
    "btn-primary-fg",
    "btn-primary-bg",
    "10.54",
    "16.29",
  ),
  pair(
    "light",
    "--signal-clear UI on sheet",
    "signal-clear",
    "bg-sheet",
    "4.36",
    "AA-UI",
  ),
  pair(
    "light",
    "--signal-clear-text on tint",
    "signal-clear-text",
    "signal-clear-bg",
    "5.96",
  ),
  pair(
    "dark",
    "--signal-clear on tint",
    "signal-clear-text",
    "signal-clear-bg",
    "7.97",
  ),
  pair(
    "light",
    "--signal-amber UI on sheet",
    "signal-amber",
    "bg-sheet",
    "3.83",
    "AA-UI",
  ),
  ...both(
    "--signal-amber UI on hold panel",
    "signal-amber",
    "hold-panel-bg",
    "3.42",
    "9.56",
    "AA-UI",
  ),
  pair(
    "light",
    "--signal-amber-text on tint",
    "signal-amber-text",
    "signal-amber-bg",
    "5.32",
  ),
  pair(
    "dark",
    "--signal-amber on tint",
    "signal-amber-text",
    "signal-amber-bg",
    "9.00",
  ),
  pair(
    "light",
    "--signal-redline UI on sheet",
    "signal-redline",
    "bg-sheet",
    "4.83",
    "AA-UI",
  ),
  pair(
    "light",
    "--signal-redline-text on tint",
    "signal-redline-text",
    "signal-redline-bg",
    "6.01",
  ),
  pair(
    "dark",
    "--signal-redline on tint",
    "signal-redline-text",
    "signal-redline-bg",
    "5.84",
  ),
];

const resolved = {
  light: resolvedColors("light"),
  dark: resolvedColors("dark"),
};
const colour = (scheme: Scheme, name: Pair["fg"]) =>
  name === "white" ? primitives.white : resolved[scheme][name];

describe("DESIGN.md contrast matrix", () => {
  const matrix = designMd.slice(
    designMd.indexOf("### Verified WCAG Contrast Matrix"),
    designMd.indexOf("### Three-Layer Token Implementation"),
  );

  it("covers every ratio the matrix states", () => {
    const statedInDoc = [...matrix.matchAll(/`(\d+\.\d\d):1/g)].map(
      (m) => m[1],
    );
    assert.equal(statedInDoc.length, 57);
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
    assert.equal(contrastRatio("#151921", "#151921"), 1);
  });

  it("needs a backdrop for a translucent background", () => {
    assert.throws(() => contrastRatio("#FFFFFF", "rgba(0, 0, 0, 0.5)"));
  });
});
