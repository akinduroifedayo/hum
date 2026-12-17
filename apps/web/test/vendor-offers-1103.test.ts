import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(
  new URL("../src/parts/vendor-offers.css", import.meta.url),
  "utf8",
);
const markup = readFileSync(
  new URL("../src/parts/VendorOffers.tsx", import.meta.url),
  "utf8",
);

test("vendor offers stack with visible labels at narrow widths", () => {
  const narrow = css.split("@container (width < 48rem) {")[1];
  assert.ok(narrow, "use the narrow layout below 48rem, including 720px");
  assert.match(
    narrow,
    /\.part-vendors-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/,
  );
  assert.match(narrow, /\.part-vendors-mobile-label\s*\{\s*display:\s*block/);
  assert.doesNotMatch(narrow, /\b(?:grid-row|order)\s*:/);
});

test("desktop headers and cells put pack first, stacked rows put unit first", () => {
  assert.match(markup, /words\.lastPrice,\s*words\.perUnit\(unit\),/);
  assert.match(
    markup,
    /\{stacked \? unitPrice : null\}[\s\S]*?\{copy\.pack\}[\s\S]*?\{stacked \? null : unitPrice\}/,
  );
});
