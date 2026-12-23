import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  type ColorTokenName,
  contrastRatio,
  contrastThreshold,
  resolvedColors,
} from "@hum/tokens";

const css = readFileSync(
  new URL("../src/parts-catalogue.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

function lastToken(
  selector: string,
  property: string,
): ColorTokenName | undefined {
  let found: string | undefined;
  for (const [, selectors = "", body = ""] of css.matchAll(
    /([^{}]+)\{([^{}]*)\}/g,
  )) {
    if (!selectors.split(",").some((s) => s.trim() === selector)) continue;
    found =
      new RegExp(`(?:^|;)\\s*${property}:[^;]*?var\\(--([\\w-]+)\\)`).exec(
        body,
      )?.[1] ?? found;
  }
  return found as ColorTokenName | undefined;
}

const rows = [
  {
    row: "Part",
    base: ".parts-result-btn",
    selected: '.parts-result-btn[aria-current="true"]',
    parts: [
      ["name", undefined],
      ["unit", ".parts-result-meta"],
      ["scope", ".parts-scope-badge"],
      ["quantity", ".parts-result-avail"],
    ],
  },
  {
    row: "picker",
    base: ".parts-fit-picker-btn",
    selected: ".parts-fit-picker-btn.is-selected",
    parts: [
      ["name", ".parts-fit-picker-name"],
      ["code", ".parts-fit-code"],
      ["scope", ".parts-scope-badge"],
      ["linked tag", ".parts-fit-linked-tag"],
      ["availability", ".parts-fit-picker-avail"],
    ],
  },
] as const;

for (const scheme of ["light", "dark"] as const) {
  const colors = resolvedColors(scheme);
  for (const { row, base, selected, parts } of rows) {
    const fill = lastToken(selected, "background");
    for (const [what, part] of parts)
      test(`${scheme}: the selected ${row} row's ${what} is readable`, () => {
        assert.ok(fill, "the selected row has a fill");
        const ink =
          (part &&
            (lastToken(`${selected} ${part}`, "color") ??
              lastToken(part, "color"))) ??
          lastToken(selected, "color") ??
          lastToken(base, "color");
        assert.ok(ink, `the ${what} has a colour`);
        const ratio = contrastRatio(colors[ink], colors[fill]);
        assert.ok(
          ratio >= contrastThreshold.AA,
          `--${ink} on --${fill} is ${ratio.toFixed(2)}:1`,
        );
      });

    // A Parts row has no gap: its ring sits on the selected fill.
    test(`${scheme}: the focused selected ${row} row's ring stands off what is under it`, () => {
      const ring = lastToken(`${base}:focus-visible`, "outline");
      const gap = lastToken(`${selected}:focus-visible`, "box-shadow") ?? fill;
      assert.ok(ring && gap, "the focused selected row has a ring");
      const ratio = contrastRatio(colors[ring], colors[gap]);
      assert.ok(
        ratio >= contrastThreshold["AA-UI"],
        `--${ring} on --${gap} is ${ratio.toFixed(2)}:1`,
      );
    });
  }
}
