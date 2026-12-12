import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #881 follow-ups on the proof page: what the two sides of a pair must share
// so a reviewer compares the parts, not the page around them.

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(css: string, selector: string): string {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `a rule for ${selector}`);
  return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
}

describe("the page wash on P3, P6 and P7 (#881 A1)", () => {
  const css = read("ui-proof/proof.css");

  it("paints each side's wash from its own sheet, not from the window", () => {
    assert.match(
      rule(css, ".proof-pair .shell-sheet.is-washed"),
      /background-attachment: scroll;/,
    );
  });

  it("lets a sample's tool bar show its sheet's wash instead of a second one", () => {
    assert.match(
      rule(css, ".proof-pair .is-washed .wash-ground"),
      /background: none;/,
    );
  });
});
