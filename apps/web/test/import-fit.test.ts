import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { questionPlace } from "../src/import/question-place.ts";
import { cssRules } from "./css-rules.ts";

const rules = cssRules(
  readFileSync(new URL("../src/import.css", import.meta.url), "utf8"),
);

function style(selector: string) {
  return Object.fromEntries(
    rules
      .filter((rule) => rule.selectors.includes(selector))
      .flatMap((rule) => rule.declarations),
  );
}

it("only visible counts take up rows above the focused control", () => {
  for (const { selectors, declarations } of rules) {
    if (selectors.some((selector) => selector.endsWith(".import-facts"))) {
      const props = Object.fromEntries(declarations);
      assert.equal(props["grid-template-rows"], undefined);
    }
  }
  assert.equal(style(".import-facts > div")["min-height"], "44px");
  const above = style(".import-narrow .import-whole > :has(~ :focus-within)");
  assert.equal(above["overflow-anchor"], "none");
});

it("wrapped header choices keep the dot on line one and a full target", () => {
  const label = style('.is-narrow .import-kind [role="radiogroup"] label');
  assert.equal(label["align-items"], "flex-start");
  assert.equal(
    style('.is-narrow .import-kind :is([role="radiogroup"] label, .hum-btn)')[
      "min-height"
    ],
    "44px",
  );
});

it("keeps identifier details in view beside the column", () => {
  for (const width of [768, 800]) {
    const place = questionPlace(
      {
        column: { left: 168, right: 352 },
        identifier: true,
        pinned: true,
        after: 168,
        keep: 0,
      },
      { width: width - 76, height: 301, scrolled: 0, scrollable: 0 },
    );
    assert.equal(place.left - 352, 8);
    assert.equal(place.left + place.width + 8, width - 76);
  }
  const body = style(
    ".import-question-place .import-question-body:has(.import-choice)",
  );
  assert.equal(body["scroll-padding-block-end"], "min(120px, 100% - 24px)");
});

it("scrolls both footers with the one-column page below 600px", () => {
  for (const selector of [
    ".import-narrow .import-question > footer",
    ".import-narrow-foot",
  ]) {
    assert.ok(
      rules.some(
        (rule) =>
          rule.within.includes("@media (height < 600px)") &&
          rule.selectors.includes(selector) &&
          Object.fromEntries(rule.declarations).position === "static",
      ),
    );
  }
});
