import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { cssRules } from "./css-rules.ts";

// `View similar requests` on a staff report (#1693): the parts of it that are
// styles or markup. What it asks and shows is tested in @hum/session.
const read = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const rules = cssRules(read("requests.css"));
const source = read("requests/SimilarRequests.tsx");

const declared = (selector: string, within: string[] = []) =>
  Object.fromEntries(
    rules
      .filter(
        (r) =>
          r.selectors.includes(selector) &&
          JSON.stringify(r.within) === JSON.stringify(within),
      )
      .flatMap((r) => r.declarations),
  );

describe("the help line of a staff report (#1693)", () => {
  it("holds the help and the link in one cell, so the taller sets its height", () => {
    assert.equal(declared(".req-help-line").display, "grid");
    assert.equal(declared(".req-help-line > *")["grid-area"], "1 / 1");
    // Hidden, not removed: it keeps its room and leaves the accessibility tree.
    assert.deepEqual(declared(".req-help-line [data-off]"), {
      visibility: "hidden",
    });
    assert.match(source, /<p className="req-muted" data-off=\{found/);
    assert.match(source, /<span[^>]*aria-hidden="true"\s+data-off/);
  });

  it("is what describes the field, whichever of the two shows", () => {
    assert.match(
      source,
      /<div id=\{`\$\{fieldId\}-help`\} className="req-help-line">/,
    );
    assert.equal(source.match(/-help`\}/g)?.length, 1);
    assert.match(
      read("requests/RequestForm.tsx"),
      /help \? `\$\{id\}-help` : undefined/,
    );
  });
});

describe("the Similar requests dialog (#1693)", () => {
  it("is a 520px window down to 640px, and leaves other dialogs alone", () => {
    const between = ["@media (min-width: 640px) and (max-width: 767px)"];
    const window = declared(".at-dialog.req-similar", between);
    assert.equal(window["min-width"], "0");
    assert.equal(window["max-width"], "calc(100vw - 32px)");
    assert.equal(window.height, "fit-content");
    assert.equal(window.margin, "auto");
    for (const rule of rules)
      if (JSON.stringify(rule.within) === JSON.stringify(between))
        for (const selector of rule.selectors)
          assert.match(selector, /\.req-similar\b/);
  });

  it("takes focus back when Try again goes as it is pressed", () => {
    assert.match(
      source,
      /if \(!ref\.current\?\.contains\(document\.activeElement\)\) title\.current\?\.focus\(\);\s*\}, \[view\.load\.kind\]\);/,
    );
  });
});
