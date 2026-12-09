import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Cost and time rows use the shared row type (#652, DESIGN.md Typography:
// row title Geist 13px / 600 / 18px, meta the shared meta size).

const css = readFileSync(new URL("../src/cost.css", import.meta.url), "utf8");
const rule = (selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `${selector} is in cost.css`);
  return css.slice(at, css.indexOf("}", at));
};

test("a cost row title is the row title type", () => {
  const title = rule(".cost-row-title");
  assert.match(title, /font-size: var\(--type-row-title-size\);/);
  assert.match(title, /font-weight: var\(--type-row-title-weight\);/);
  assert.match(title, /line-height: var\(--type-row-title-line-height\);/);
  assert.doesNotMatch(title, /font-size: \d+px/);
});

test("a cost row's meta line is the shared meta size", () => {
  const meta = rule(".cost-row-meta");
  assert.match(meta, /font-size: var\(--type-meta-size\);/);
  assert.match(meta, /letter-spacing: var\(--type-meta-tracking\);/);
  assert.match(meta, /color: var\(--text-muted\);/);
});

test("the roll-up's group toggle keeps the row title type", () => {
  const toggle = rule(".asset-cost-group-toggle");
  assert.doesNotMatch(toggle, /font(-size)?: /);
  assert.doesNotMatch(toggle, /font-weight/);
});
