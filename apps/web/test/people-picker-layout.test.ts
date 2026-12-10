import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

test("a picker row's checkbox keeps its own size inside the People field", () => {
  // `.labour-field :is(input, select)` (0,1,1) sets width: 100%; the menu sits
  // inside that field, so the checkbox rule must outrank it and reset the width,
  // or the box fills the row and the name is squeezed to zero width.
  const css = source("labour/labour-settings.css");
  const rule = /\.tsp-row input\[type="checkbox"\]\s*\{([^}]*)\}/.exec(css);
  assert.ok(rule, "checkbox rule with (0,2,1) specificity");
  const body = rule[1] ?? "";
  assert.match(body, /width:\s*auto/);
  assert.match(body, /flex:\s*none/);
});

test("Export N entries stays one run of words inside the flex button", () => {
  // The primary button is a flex box with a gap; bare text nodes around the
  // mono count would each become a spaced flex item ("Export  0  entries").
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  const label = /function PrimaryLabel[\s\S]*?\n}\n/.exec(tsx)?.[0] ?? "";
  assert.match(label, /return \(\s*<span>\s*\{label\.slice\(0, at\)\}/);
});
