import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { cssRules, inKeyframes } from "./css-rules.ts";

const SWITCH = '[data-look="next"]';

/** Every selector in a stylesheet, media blocks included, split at its commas. */
const selectors = (css: string) =>
  cssRules(css)
    .filter((rule) => !inKeyframes(rule))
    .flatMap((rule) => rule.selectors);

const unswitched = (css: string) =>
  selectors(css).filter(
    (selector) =>
      !/^(:root)?\[data-look="next"\]|^:where\(\[data-look="next"\]\) /.test(
        selector,
      ),
  );

describe("the new look's stylesheets do nothing with the switch off", () => {
  for (const file of ["look.css", "look-work-orders.css"])
    it(`${file} puts ${SWITCH} in every selector`, () => {
      const css = readFileSync(
        new URL(`../src/${file}`, import.meta.url),
        "utf8",
      );
      assert.deepEqual(unswitched(css), []);
    });

  it("names each selector that has no switch", () => {
    assert.deepEqual(
      unswitched(`
        @import "./more.css";
        ${SWITCH} .a, .b { color: red }
        @media (min-width: 1px) { ${SWITCH} .c { color: red } .d { color: red } }
        :is(${SWITCH} .e, .f) { color: red }
        @keyframes next-in { from { opacity: 0 } }
      `),
      ['@import "./more.css"', ".b", ".d", `:is(${SWITCH} .e, .f)`],
    );
  });
});
