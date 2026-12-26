import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

test("a picker row is the Checkbox part, stretched so the count sits at the end", () => {
  // The part's label is a flex row of box and text; the row's own rules widen
  // it and let the text span take the rest, or the count would hug the name.
  const css = source("labour/labour-settings.css");
  assert.match(css, /\.tsp-row > label\s*\{[^}]*width:\s*100%/);
  assert.match(css, /\.tsp-row > label > span:last-child\s*\{[^}]*flex:\s*1/);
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

test("a People load keeps the still skeleton however long it lasts", () => {
  // DESIGN.md › Menu states › Loading people.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  const loading =
    /state === "loading" \? \([\s\S]*?\) : state === "failed"/.exec(tsx)?.[0] ??
    "";
  assert.match(loading, /<SkeletonLines rows=\{5\}/);
});

test("the export live region speaks the first Counting entries… when the dialog opens", () => {
  // The region starts empty, so its first row must be compared with nothing
  // said yet, not with the row it is about to say.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  assert.doesNotMatch(tsx, /lastSpoken = useRef\(state\.spoken\)/);
  assert.match(tsx, /lastSpoken = useRef\(""\)/);
});
