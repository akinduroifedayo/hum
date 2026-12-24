import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #801: the Backlog sheet on phones. DESIGN.md Hum accents › One primary
// action: a list never puts a filled primary on every row. Since #1359 Choose
// shift (and Plan work order, the same slot) is text in the link colour
// (Planner’s week › Backlog); it was the standard secondary before.

const screen = readFileSync(
  new URL("../src/work-orders/WeekBacklogSheet.tsx", import.meta.url),
  "utf8",
);

/** The Backlog row's schedule action: the element around `label.14`. */
function scheduleButton(): string {
  const at = screen.indexOf('PlannerWeekScreen.label.14"');
  assert.ok(at > 0, "Choose shift label not found");
  const open = screen.lastIndexOf("<", screen.lastIndexOf("label=", at));
  const close = screen.indexOf("/>", at);
  return screen.slice(open, close + 2);
}

describe("Backlog rows have no filled primary (#801)", () => {
  it("draws Choose shift and Plan work order as text in the link colour", () => {
    const button = scheduleButton();
    assert.match(button, /^<TextButton\b/);
    assert.match(button, /PlannerWeekScreen\.label\.13"/);
    // TextButton is the link colour unless told otherwise.
    assert.doesNotMatch(button, /\btone=/);
  });

  it("draws no filled button in the whole list", () => {
    assert.doesNotMatch(screen, /ctaPrimaryBg|ctaPrimaryFg|porcelain/i);
    assert.doesNotMatch(screen, /<PrimaryButton\b/);
  });
});
