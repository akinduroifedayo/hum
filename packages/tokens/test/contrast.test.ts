import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ColorTokenName,
  type ContrastLevel,
  contrastRatio,
  contrastThreshold,
  resolvedColors,
} from "../src/index.ts";
import { designMd } from "./design-md.ts";

const light = resolvedColors("light");
const dark = resolvedColors("dark");

interface Pair {
  /** Matrix row (DESIGN.md "Verified WCAG Contrast Matrix") and what is checked. */
  row: string;
  fg: string;
  bg: string;
  /** Opaque surface under a translucent `bg`. */
  backdrop?: string;
  /** Ratio exactly as DESIGN.md states it. */
  stated: string;
  level: ContrastLevel;
}

const L = (n: ColorTokenName) => light[n];
const D = (n: ColorTokenName) => dark[n];
const white = L("btn-primary-fg");

// Every ratio in the matrix, built from token names so a value change is caught.
const pairs: Pair[] = [
  {
    row: "--bg-dock light w/ white",
    fg: white,
    bg: L("bg-dock"),
    stated: "18.59",
    level: "AAA",
  },
  {
    row: "--bg-tray light w/ ink",
    fg: L("text-primary"),
    bg: L("bg-tray"),
    stated: "16.76",
    level: "AAA",
  },
  {
    row: "--bg-sheet light w/ ink",
    fg: L("text-primary"),
    bg: L("bg-sheet"),
    stated: "18.59",
    level: "AAA",
  },
  {
    row: "--bg-sheet dark w/ ink",
    fg: D("text-primary"),
    bg: D("bg-sheet"),
    stated: "16.00",
    level: "AAA",
  },
  {
    row: "--bg-ios-canvas dark w/ ink",
    fg: D("text-primary"),
    bg: D("bg-ios-canvas"),
    stated: "17.67",
    level: "AAA",
  },
  {
    row: "--text-primary light",
    fg: L("text-primary"),
    bg: L("bg-sheet"),
    stated: "18.59",
    level: "AAA",
  },
  {
    row: "--text-primary dark",
    fg: D("text-primary"),
    bg: D("bg-sheet"),
    stated: "16.00",
    level: "AAA",
  },
  {
    row: "--text-secondary light",
    fg: L("text-secondary"),
    bg: L("bg-sheet"),
    stated: "7.56",
    level: "AAA",
  },
  {
    row: "--text-secondary dark",
    fg: D("text-secondary"),
    bg: D("bg-sheet"),
    stated: "11.95",
    level: "AAA",
  },
  {
    row: "--text-muted light",
    fg: L("text-muted"),
    bg: L("bg-sheet"),
    stated: "5.46",
    level: "AA",
  },
  {
    row: "--text-muted dark on surface",
    fg: D("text-muted"),
    bg: D("bg-sheet"),
    stated: "6.93",
    level: "AA",
  },
  {
    row: "--text-muted dark on dock",
    fg: D("text-muted"),
    bg: D("bg-dock"),
    stated: "7.66",
    level: "AAA",
  },
  {
    row: "--signal-focus light",
    fg: L("signal-focus"),
    bg: L("bg-sheet"),
    stated: "6.70",
    level: "AA",
  },
  {
    row: "--signal-focus dark button fill w/ white",
    fg: white,
    bg: D("btn-ai-bg"),
    stated: "5.17",
    level: "AA",
  },
  {
    row: "--signal-focus dark ink on surface",
    fg: D("signal-focus"),
    bg: D("bg-sheet"),
    stated: "6.92",
    level: "AA",
  },
  {
    row: "--signal-focus dark ink on focus tint",
    fg: D("signal-focus"),
    bg: D("signal-focus-bg"),
    backdrop: D("bg-sheet"),
    stated: "6.00",
    level: "AA",
  },
  {
    row: "--signal-clear light UI",
    fg: L("signal-clear"),
    bg: L("bg-sheet"),
    stated: "4.36",
    level: "AA-UI",
  },
  {
    row: "--signal-clear light text on tint",
    fg: L("signal-clear-text"),
    bg: L("signal-clear-bg"),
    stated: "5.96",
    level: "AA",
  },
  {
    row: "--signal-clear dark on tint",
    fg: D("signal-clear-text"),
    bg: D("signal-clear-bg"),
    backdrop: D("bg-sheet"),
    stated: "7.74",
    level: "AAA",
  },
  {
    row: "--signal-clear dark on surface",
    fg: D("signal-clear"),
    bg: D("bg-sheet"),
    stated: "9.16",
    level: "AAA",
  },
  {
    row: "--signal-amber light UI",
    fg: L("signal-amber"),
    bg: L("bg-sheet"),
    stated: "3.83",
    level: "AA-UI",
  },
  {
    row: "--signal-amber light text on tint",
    fg: L("signal-amber-text"),
    bg: L("signal-amber-bg"),
    stated: "5.32",
    level: "AA",
  },
  {
    row: "--signal-amber dark on tint",
    fg: D("signal-amber-text"),
    bg: D("signal-amber-bg"),
    backdrop: D("bg-sheet"),
    stated: "8.57",
    level: "AAA",
  },
  {
    row: "--signal-amber dark on surface",
    fg: D("signal-amber"),
    bg: D("bg-sheet"),
    stated: "10.55",
    level: "AAA",
  },
  {
    row: "--signal-redline light",
    fg: L("signal-redline"),
    bg: L("bg-sheet"),
    stated: "4.83",
    level: "AA",
  },
  {
    row: "--signal-redline light text on tint",
    fg: L("signal-redline-text"),
    bg: L("signal-redline-bg"),
    stated: "6.01",
    level: "AA",
  },
  {
    row: "--signal-redline dark on tint",
    fg: D("signal-redline-text"),
    bg: D("signal-redline-bg"),
    backdrop: D("bg-sheet"),
    stated: "5.57",
    level: "AA",
  },
  {
    row: "--signal-redline dark on surface",
    fg: D("signal-redline"),
    bg: D("bg-sheet"),
    stated: "6.36",
    level: "AA",
  },
];

describe("DESIGN.md contrast matrix", () => {
  const matrix = designMd.slice(
    designMd.indexOf("### Verified WCAG Contrast Matrix"),
    designMd.indexOf("### Three-Layer Token Implementation"),
  );

  it("covers every ratio the matrix states", () => {
    const statedInDoc = [...matrix.matchAll(/`(\d+\.\d\d):1/g)].map(
      (m) => m[1],
    );
    assert.equal(statedInDoc.length, 28);
    assert.deepEqual(
      [...statedInDoc].sort(),
      pairs.map((p) => p.stated).sort(),
    );
  });

  for (const pair of pairs) {
    it(`${pair.row}: ${pair.stated}:1 meets ${pair.level}`, () => {
      const ratio = contrastRatio(pair.fg, pair.bg, pair.backdrop);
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
