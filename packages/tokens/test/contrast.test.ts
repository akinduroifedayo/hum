import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pairs } from "../scripts/contrast-pairs.ts";
import {
  type ColorTokenName,
  type ContrastLevel,
  contrastRatio,
  contrastThreshold,
  resolvedColors,
} from "../src/index.ts";
import { designMd } from "./design-md.ts";

describe("DESIGN.md contrast matrix", () => {
  const matrix = designMd.slice(
    designMd.indexOf("### Verified WCAG Contrast Matrix"),
    designMd.indexOf("### Three-Layer Token Implementation"),
  );
  const rows = [
    ...matrix.matchAll(
      /^\| (.+?) \| (light|dark) \| (#\w{6}) \| (#\w{6}) \| `(\d+\.\d\d):1` \|$/gm,
    ),
  ];

  it("states every pair, in order, from today's tokens", () => {
    assert.equal(pairs.length, 78);
    assert.deepEqual(
      rows.map(([, row, scheme, fg, bg]) => ({ row, scheme, fg, bg })),
      pairs.map(({ row, scheme, fg, bg }) => ({ row, scheme, fg, bg })),
    );
  });

  pairs.forEach(({ row, scheme, fg, bg, level }, i) => {
    it(`${scheme} ${row} meets ${level}`, () => {
      const ratio = contrastRatio(fg, bg);
      assert.equal(rows[i]?.[5], ratio.toFixed(2));
      assert.ok(ratio >= contrastThreshold[level], `${ratio} below ${level}`);
    });
  });
});

const grounds: ColorTokenName[] = [
  "bg-ground",
  "bg-sheet",
  "bg-elevated",
  "signal-focus-bg",
];

interface Check {
  colours: ColorTokenName[];
  on: ColorTokenName[];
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
  // A field can sit in a selected row, or in one with a warning.
  {
    colours: ["border-control"],
    on: [
      ...grounds,
      "bg-tray",
      "signal-clear-bg",
      "signal-amber-bg",
      "signal-redline-bg",
    ],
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

describe("contrast on every ground a colour sits on", () => {
  for (const scheme of ["light", "dark"] as const)
    for (const [scope, checks, under] of [
      ["page", page, "bg-sheet"],
      ["rail", rail, "rail-bg"],
    ] as const) {
      const colour = resolvedColors(scheme, scope);
      it(`${scope}, ${scheme}`, () => {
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
      const colour = resolvedColors(scheme, "rail");
      assert.equal(colour["rail-count-bg"], "#D73431");
      assert.equal(colour["rail-count-fg"], "#FFFFFF");
    }
  });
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
