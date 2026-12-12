import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #433: under 768px the Week options trigger wraps to the left of the header,
// so a list pinned to the trigger's right edge ran off the left of the screen
// (Schedule changes and Unlock week started 69.7px offscreen at 390px).
// Since #870 the Menu part places the list: it flips and shifts to stay 8px
// inside the window wherever the trigger wraps, so week.css must not place
// it again, and the page must draw Week options through the part.

const css = readFileSync(new URL("../src/week.css", import.meta.url), "utf8");
const page = readFileSync(
  new URL("../src/planner/PlannerWeekPage.tsx", import.meta.url),
  "utf8",
);
const menuPart = readFileSync(
  new URL("../src/ui/menu.tsx", import.meta.url),
  "utf8",
);

/** The body of the top-level `function WeekOptions`. */
function weekOptions(source: string): string {
  const start = source.indexOf("\nfunction WeekOptions(");
  assert.ok(start >= 0, "PlannerWeekPage.tsx has a top-level WeekOptions");
  const next = source.indexOf("\nfunction ", start + 1);
  return source.slice(start, next < 0 ? undefined : next);
}

describe("Week options list stays on screen (#433, #870)", () => {
  it("is drawn by the Menu part, under its labelled button", () => {
    assert.match(page, /from "@\/menu\.tsx"/);
    const body = weekOptions(page);
    assert.match(body, /<MenuTrigger>/);
    assert.match(body, /<Menu aria-label=\{weekCopy\.weekOptions\}>/);
    assert.match(body, /<MenuItem\b/);
    // Under a labelled button the part's default, "bottom start", holds.
    assert.doesNotMatch(body, /placement=/);
    assert.match(page, /<WeekOptions\b/);
  });

  it("keeps the part's 8px window margin", () => {
    assert.match(menuPart, /containerPadding=\{8\}/);
  });

  it("has no screen-drawn list or position of its own", () => {
    assert.doesNotMatch(css, /\.wk-options/);
    assert.doesNotMatch(page, /wk-options/);
    assert.doesNotMatch(page, /optionsOpen/);
  });
});
