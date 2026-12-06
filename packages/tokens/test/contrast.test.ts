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
  /** Row in `r9/handoff/contrast-pairs.json`, and the scheme it is checked in. */
  row: string;
  scheme: Scheme;
  fg: ColorTokenName | "white";
  bg: ColorTokenName;
  /** Ratio exactly as DESIGN.md states it. */
  stated: string;
  level: ContrastLevel;
}

const pair = (
  scheme: Scheme,
  row: string,
  fg: Pair["fg"],
  bg: ColorTokenName,
  stated: string,
  level: ContrastLevel = "AA",
): Pair => ({ scheme, row, fg, bg, stated, level });

// Every ratio in the matrix, built from token names so a value change is caught.
const pairs: Pair[] = [
  pair("light", "--bg-ground w/ ink", "text-primary", "bg-ground", "16.73"),
  pair("dark", "--bg-ground w/ ink", "text-primary", "bg-ground", "17.21"),
  pair("light", "--bg-sheet w/ ink", "text-primary", "bg-sheet", "18.50"),
  pair("dark", "--bg-sheet w/ ink", "text-primary", "bg-sheet", "15.48"),
  pair("light", "--bg-tray w/ ink", "text-primary", "bg-tray", "15.59"),
  pair("dark", "--bg-tray w/ ink", "text-primary", "bg-tray", "16.47"),
  pair("dark", "--bg-elevated w/ ink", "text-primary", "bg-elevated", "13.03"),
  pair("light", "--bg-dock w/ white", "white", "bg-dock", "18.01"),
  pair("dark", "--bg-dock w/ white", "white", "bg-dock", "19.90"),
  pair(
    "light",
    "--bg-plate-hero w/ text-on-hero",
    "text-on-hero",
    "bg-plate-hero",
    "16.30",
  ),
  pair(
    "dark",
    "--bg-plate-hero w/ text-on-hero",
    "text-on-hero",
    "bg-plate-hero",
    "11.11",
  ),
  pair(
    "light",
    "--text-on-hero-meta",
    "text-on-hero-meta",
    "bg-plate-hero",
    "9.86",
  ),
  pair(
    "dark",
    "--text-on-hero-meta",
    "text-on-hero-meta",
    "bg-plate-hero",
    "9.09",
  ),
  pair(
    "light",
    "--text-secondary on plate",
    "text-secondary",
    "bg-sheet",
    "9.30",
  ),
  pair(
    "dark",
    "--text-secondary on plate",
    "text-secondary",
    "bg-sheet",
    "10.98",
  ),
  pair("light", "--text-muted on plate", "text-muted", "bg-sheet", "6.28"),
  pair("light", "--text-muted on recess", "text-muted", "bg-tray", "5.30"),
  pair("dark", "--text-muted on plate", "text-muted", "bg-sheet", "6.78"),
  pair("dark", "--text-muted on recess", "text-muted", "bg-tray", "7.22"),
  pair(
    "light",
    "--border-control on plate",
    "border-control",
    "bg-sheet",
    "3.94",
    "AA-UI",
  ),
  pair(
    "light",
    "--border-control on recess",
    "border-control",
    "bg-tray",
    "3.32",
    "AA-UI",
  ),
  pair(
    "dark",
    "--border-control on plate",
    "border-control",
    "bg-sheet",
    "4.06",
    "AA-UI",
  ),
  pair(
    "dark",
    "--border-control on recess",
    "border-control",
    "bg-tray",
    "4.32",
    "AA-UI",
  ),
  pair("light", "--signal-focus on plate", "signal-focus", "bg-sheet", "6.70"),
  pair("dark", "--signal-focus on plate", "signal-focus", "bg-sheet", "6.81"),
  pair(
    "dark",
    "--signal-focus on focus tint",
    "signal-focus",
    "signal-focus-bg",
    "5.78",
  ),
  pair(
    "light",
    "--signal-focus-on-hero",
    "signal-focus-on-hero",
    "bg-plate-hero",
    "6.41",
    "AA-UI",
  ),
  pair(
    "dark",
    "--signal-focus-on-hero",
    "signal-focus-on-hero",
    "bg-plate-hero",
    "4.37",
    "AA-UI",
  ),
  pair(
    "light",
    "--btn-primary fg on bg",
    "btn-primary-fg",
    "btn-primary-bg",
    "10.54",
  ),
  pair(
    "dark",
    "--btn-primary fg on bg",
    "btn-primary-fg",
    "btn-primary-bg",
    "16.29",
  ),
  pair("light", "--btn-ai-bg w/ white", "white", "btn-ai-bg", "6.70"),
  pair("dark", "--btn-ai-bg w/ white", "white", "btn-ai-bg", "5.17"),
  pair(
    "light",
    "--signal-clear UI on plate",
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
    "--signal-amber UI on plate",
    "signal-amber",
    "bg-sheet",
    "3.83",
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
    "--signal-redline UI on plate",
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
    assert.equal(statedInDoc.length, 41);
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
