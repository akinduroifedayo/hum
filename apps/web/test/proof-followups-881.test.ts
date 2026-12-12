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

describe("Add person, side by side (#881 A2)", () => {
  const rebuild = read("ui-proof/rebuilds/AddPersonRebuild.tsx");
  const css = read("ui-proof/proof.css");

  it("draws the add-more links at today's height, padding and gap", () => {
    const at = rebuild.indexOf('<div className="add-more');
    const row = rebuild.slice(at, rebuild.indexOf("</div>", at));
    assert.match(row, /^<div className="add-more proof-add-more">/);
    assert.equal(row.match(/<Button\b/g)?.length, 2);
    assert.equal(row.match(/<Button\s+size="small"/g)?.length, 2);
    const links = rule(css, ".proof-add-more > button");
    assert.match(links, /height: auto;/);
    assert.match(links, /padding-inline: 0;/);
    assert.match(links, /gap: var\(--compact-space\);/);
    assert.match(links, /border: 0;/);
  });

  it("gives the Site chevron today's field chevron colour, --text-muted", () => {
    assert.match(read("ui/select.tsx"), /chevron: "text-text-tertiary"/);
    assert.match(
      read("ui/theme.css"),
      /--color-text-tertiary: var\(--text-muted\);/,
    );
  });
});

describe("P5 inside a Hum screen at narrow widths (#881 AC6)", () => {
  const css = read("ui-proof/proof.css");

  it("sizes the overlay's column to the overlay, so a dialog's max-width can shrink it", () => {
    assert.match(
      rule(css, ".proof-overlay"),
      /grid-template-columns: minmax\(0, 1fr\);/,
    );
  });
});
