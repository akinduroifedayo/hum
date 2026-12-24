import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
const body = (css: string, selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  assert.notEqual(at, -1, selector);
  return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
};

describe("People and Agents rows (#1352)", () => {
  const css = read("../src/people.css");

  it("fills the selected row to its edges and draws no line around it", () => {
    const row = body(css, ".person-row");
    assert.match(
      row,
      /border: var\(--hairline-width\) solid transparent;/,
      "a clear border shows in forced colours and moves nothing",
    );
    assert.doesNotMatch(row, /border-radius|background-clip|margin/);
    assert.equal(
      body(css, '.person-row[aria-current="true"]').trim(),
      "background: var(--signal-focus-bg);",
    );
  });

  it("starts the words 14px in, the border included, on a 42px row", () => {
    const row = body(css, ".person-row");
    assert.match(row, /min-height: 42px;/);
    assert.match(row, /box-sizing: border-box;/);
    assert.match(row, /calc\(14px - var\(--hairline-width\)\)/);
  });

  it("puts what doesn't fit beside the name under it, and cuts no state", () => {
    assert.match(body(css, ".person-row .person-row-text"), /flex-wrap: wrap;/);
    assert.match(
      body(css, ".person-row .person-row-meta"),
      /white-space: normal;/,
    );
    assert.doesNotMatch(css, /9999/);
    assert.doesNotMatch(
      body(css, ".agent-row-writes"),
      /overflow|ellipsis|shrink|min-width/,
    );
    // The rows with less room keep the state and drop the role and key ending.
    assert.match(
      css,
      /@container people-row \(width < 420px\) \{\s*\.agent-row :is\(\.agent-row-roles, \.agent-row-key:not\(\.agent-row-writes\)\) \{\s*position: absolute;/,
    );
  });

  it("leaves room for the name, with the badges together under it when they don't fit", () => {
    assert.match(body(css, ".person-row"), /flex-wrap: wrap;/);
    assert.match(
      body(css, ".person-row .person-row-text"),
      /flex-basis: 120px;/,
    );
    assert.match(body(css, ".person-row-badges"), /flex: none;/);
  });

  it("sets the agent's times and counts in Geist", () => {
    const figures = body(css, ".agent-activity dd");
    assert.match(figures, /font-variant-numeric: tabular-nums;/);
    assert.doesNotMatch(figures, /mono|--type-code/);
  });
});

describe("PM record at phone width (#1353)", () => {
  it("keeps Version history on one line and cuts the PM's name on a phone", () => {
    assert.match(
      read("../src/pms.css"),
      /\.pm-crumbs:has\(> li:nth-child\(3\)\) > li:is\(:first-child, :last-child\) \{\s*flex-shrink: 0;\s*white-space: nowrap;/,
    );
  });
});

describe("Asset register rows (#1353)", () => {
  it("are the register height with a mouse and 44px by touch", () => {
    const css = read("../src/assets.css");
    assert.match(
      css,
      /@media \(min-width: 768px\) \{\s*\.asset-register \.loc-content-row td \{\s*height: var\(--web-row-height\);\s*padding-block: 0;/,
    );
    assert.match(
      css,
      /@media \(min-width: 768px\) and \(pointer: coarse\) \{\s*\.asset-register \.loc-content-row td \{\s*height: 44px;/,
    );
  });
});

describe("A part's storerooms and bins (#1353)", () => {
  const css = read("../src/part-record.css");

  it("sets the stock columns in Geist, aligned right", () => {
    const figures = body(css, ".part-record .part-bins .is-num");
    assert.match(figures, /text-align: end;/);
    assert.match(figures, /font-variant-numeric: tabular-nums;/);
    assert.doesNotMatch(figures, /font-family/);
  });

  it("keeps a bin code on one line until it would take the figures' room", () => {
    assert.match(
      body(css, ".part-record .part-bins :is(th, td)"),
      /white-space: nowrap;/,
    );
    const label = body(css, ".part-record .part-bins :is(th, td) > span");
    assert.match(label, /width: max-content;/);
    assert.match(label, /max-width: 40cqi;/);
  });
});

describe("New PM trigger cells (#1353, #1360)", () => {
  it("stand three across from 1024px only: narrower cut their words", () => {
    assert.match(
      read("../src/pms/PmTriggerFields.tsx"),
      /optionsClassName="hum-choices is-trio"/,
    );
    assert.match(
      read("../src/primitives.css"),
      /@media \(min-width: 1024px\) \{\s*\.hum-choices\.is-trio \{/,
    );
  });
});
