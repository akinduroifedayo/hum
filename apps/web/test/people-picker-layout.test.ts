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

test("Enter in the People search never submits the export form", () => {
  // The search sits inside the export <form>; a bare Enter in a text input
  // submits it implicitly, so the search must swallow Enter itself.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  const search = /<input\s+ref=\{searchRef\}[\s\S]*?\/>/.exec(tsx)?.[0] ?? "";
  assert.ok(search, "the search input");
  assert.match(
    search,
    /onKeyDown=\{[\s\S]*?key === "Enter"[\s\S]*?preventDefault\(\)/,
  );
});

test("the closing People popover leaves the tab order as soon as it starts closing", () => {
  // During its 100ms exit the menu is still in the DOM; it must be inert so a
  // quick Tab from the field can't land in it and lose focus on unmount.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  const menu = /<div\s+ref=\{menuRef\}[\s\S]*?>/.exec(tsx)?.[0] ?? "";
  assert.ok(menu, "the menu element");
  assert.match(menu, /inert=\{menu === "closing"\}/);
});

test("a People load past two seconds hands the still skeleton over to the long-wait loader", () => {
  // DESIGN.md › Menu states › Loading people: a skeleton, then the long-wait
  // loader after 2s (motion spec: fades in 200ms over the still skeleton,
  // one Plate machine at a time, crossfading every 1.2s).
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  assert.match(tsx, /LONG_WAIT_MS/);
  const loading =
    /state === "loading" \? \([\s\S]*?\) : state === "failed"/.exec(tsx)?.[0] ??
    "";
  assert.match(loading, /<SkeletonLines/);
  assert.match(loading, /<LongWaitLoader/);
  const states = source("shell/States.tsx");
  assert.match(states, /export function LongWaitLoader/);
  for (const machine of ["Pump", "Motor", "Conveyor", "Panel"])
    assert.match(states, new RegExp(`plateScenes\\.machine${machine}`));
  const css = source("states.css");
  assert.match(css, /\.state-long-wait\s*\{[^}]*animation:[^}]*200ms/);
  assert.match(css, /1200ms|4800ms/);
});

test("the export live region speaks the first Counting entries… when the dialog opens", () => {
  // The region starts empty, so its first row must be compared with nothing
  // said yet, not with the row it is about to say.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  assert.doesNotMatch(tsx, /lastSpoken = useRef\(state\.spoken\)/);
  assert.match(tsx, /lastSpoken = useRef\(""\)/);
});
