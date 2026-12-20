import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  type ColorTokenName,
  contrastRatio,
  contrastThreshold,
  resolvedColors,
} from "@hum/tokens";

// The selected Part row is a violet fill (#1121): every word on it has to be
// readable there, in both themes.

const css = readFileSync(
  new URL("../src/parts-catalogue.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

/** The last `property` token set by a rule that lists `selector`. */
function token(selector: string, property: string): ColorTokenName | undefined {
  let found: string | undefined;
  for (const [, selectors = "", body = ""] of css.matchAll(
    /([^{}]+)\{([^{}]*)\}/g,
  )) {
    if (!selectors.split(",").some((s) => s.trim() === selector)) continue;
    found =
      new RegExp(`(?:^|;)\\s*${property}:\\s*var\\(--([\\w-]+)\\)`).exec(
        body,
      )?.[1] ?? found;
  }
  return found as ColorTokenName | undefined;
}

const selected = '.parts-result-btn[aria-current="true"]';
const fill = token(selected, "background");

for (const scheme of ["light", "dark"] as const)
  for (const [what, part] of [
    ["name", undefined],
    ["unit", ".parts-result-meta"],
    ["scope", ".parts-scope-badge"],
    ["quantity", ".parts-result-avail"],
  ] as const)
    test(`${scheme}: the selected Part row's ${what} is readable`, () => {
      assert.ok(fill, "the selected row has a fill");
      const ink = part
        ? (token(`${selected} ${part}`, "color") ?? token(part, "color"))
        : (token(selected, "color") ?? token(".parts-result-btn", "color"));
      assert.ok(ink, `the ${what} has a colour`);
      const ratio = contrastRatio(
        resolvedColors(scheme)[ink],
        resolvedColors(scheme)[fill],
      );
      assert.ok(
        ratio >= contrastThreshold.AA,
        `--${ink} on --${fill} is ${ratio.toFixed(2)}:1`,
      );
    });
