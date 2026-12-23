import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ContrastLevel,
  contrastRatio,
  contrastThreshold,
  type NextColorName,
  nextResolvedColors,
} from "../src/index.ts";

const grounds: NextColorName[] = [
  "bg-ground",
  "bg-sheet",
  "bg-elevated",
  "signal-focus-bg",
];

interface Check {
  colours: NextColorName[];
  on: NextColorName[];
  level: ContrastLevel;
}

const page: Check[] = [
  {
    colours: [
      "text-primary",
      "text-secondary",
      "text-muted",
      "link-fg",
      "tab-current-fg",
      "signal-clear-text",
      "signal-amber-text",
      "signal-redline-text",
    ],
    on: grounds,
    level: "AA",
  },
  { colours: ["btn-primary-fg"], on: ["btn-primary-bg"], level: "AA" },
  {
    colours: ["signal-clear-text", "text-primary"],
    on: ["signal-clear-bg"],
    level: "AA",
  },
  {
    colours: ["signal-amber-text", "text-primary"],
    on: ["signal-amber-bg"],
    level: "AA",
  },
  {
    colours: ["signal-redline-text", "text-primary"],
    on: ["signal-redline-bg"],
    level: "AA",
  },
  // A field never sits on a selected row, whose fill drops its outline below 3:1.
  {
    colours: ["border-control"],
    on: ["bg-ground", "bg-sheet", "bg-elevated"],
    level: "AA-UI",
  },
  {
    colours: ["focus-ring"],
    on: [...grounds, "focus-ring-gap"],
    level: "AA-UI",
  },
  {
    colours: [
      "data-series-1",
      "data-series-2",
      "data-series-3",
      "data-last-period",
    ],
    on: ["bg-ground", "bg-sheet", "bg-elevated"],
    level: "AA-UI",
  },
  { colours: ["data-limit"], on: ["bg-sheet"], level: "AA-UI" },
];

const rail: Check[] = [
  {
    colours: ["nav-fg", "text-secondary", "text-muted"],
    on: ["rail-bg", "bg-elevated", "bg-sheet"],
    level: "AA",
  },
  {
    colours: ["text-primary", "tab-current-fg"],
    on: [
      "rail-bg",
      "bg-elevated",
      "bg-sheet",
      "nav-hover-bg",
      "nav-press-bg",
      "tab-current-bg",
    ],
    level: "AA",
  },
  { colours: ["rail-count-fg"], on: ["rail-count-bg"], level: "AA" },
  {
    colours: ["focus-ring-on-dock"],
    on: ["rail-bg", "focus-ring-gap", "tab-current-bg"],
    level: "AA-UI",
  },
];

describe("the new look's contrast", () => {
  for (const scheme of ["light", "dark"] as const)
    for (const [scope, checks, under] of [
      ["page", page, "bg-sheet"],
      ["rail", rail, "rail-bg"],
    ] as const) {
      const colour = nextResolvedColors(scheme, scope);
      it(`reads on every ground it sits on: ${scope}, ${scheme}`, () => {
        for (const { colours, on, level } of checks)
          for (const fg of colours)
            for (const bg of on) {
              const ratio = contrastRatio(
                colour[fg],
                colour[bg],
                colour[under],
              );
              assert.ok(
                ratio >= contrastThreshold[level],
                `--${fg} on --${bg}: ${ratio.toFixed(2)}:1`,
              );
            }
      });
    }

  it("puts the rail's Inbox count in white on #D73431 in both themes", () => {
    for (const scheme of ["light", "dark"] as const) {
      const colour = nextResolvedColors(scheme, "rail");
      assert.equal(colour["rail-count-bg"], "#D73431");
      assert.equal(colour["rail-count-fg"], "#FFFFFF");
    }
  });
});
