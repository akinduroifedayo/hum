import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #801: the Backlog sheet on phones. DESIGN.md Hum accents › One primary
// action and The Marigold Rule: a list of cards never puts a Marigold
// primary on every card. Choose shift (and Plan work order, the same slot)
// is the standard secondary, as Start timer is after #725; dark uses the
// same secondary (surfaceElevated with a strong border), never a fill.

const screen = readFileSync(
  new URL("../src/work-orders/WeekBacklogSheet.tsx", import.meta.url),
  "utf8",
);

/** The Backlog card's schedule button: the element around `label.14`. */
function scheduleButton(): string {
  const at = screen.indexOf('PlannerWeekScreen.label.14"');
  assert.ok(at > 0, "Choose shift label not found");
  const open = screen.lastIndexOf("<", screen.lastIndexOf("label=", at));
  const close = screen.indexOf("/>", at);
  return screen.slice(open, close + 2);
}

describe("Backlog cards have no Marigold primary (#801)", () => {
  it("draws Choose shift and Plan work order as the standard secondary", () => {
    const button = scheduleButton();
    assert.match(button, /^<PrimaryButton\b/);
    assert.match(button, /PlannerWeekScreen\.label\.13"/);
    assert.match(button, /\btone="secondary"/);
  });

  it("uses no Marigold or Porcelain fill on the cards", () => {
    const start = screen.indexOf("function BacklogCardView(");
    assert.ok(start > 0, "Backlog card not found");
    const card = screen.slice(start, screen.indexOf("\n}\n", start));
    assert.doesNotMatch(card, /ctaPrimaryBg|ctaPrimaryFg|porcelain/i);
    // Only the secondary-toned PrimaryButton draws in the card.
    for (const m of card.matchAll(/<PrimaryButton\b[\s\S]*?\/>/g))
      assert.match(m[0], /\btone="secondary"/);
  });
});
