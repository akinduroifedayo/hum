import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #823: the Backlog sheet on phones. Each card has one clear action (Choose
// shift, or Plan work order in the same slot) and a quieter plain row to open
// the work order: left-aligned body text with a trailing chevron, no violet
// text link, no Marigold, nothing centred.

const screen = readFileSync(
  new URL("../src/work-orders/PlannerWeekScreen.tsx", import.meta.url),
  "utf8",
);

/** The Backlog card: from the sheet's card map to the end of the sheet. */
function backlogCard(): string {
  const start = screen.indexOf("week.backlogAll.map((card)");
  assert.ok(start > 0, "Backlog card map not found");
  return screen.slice(start, screen.indexOf("</Modal>", start));
}

/** The element around the Open work order label (`label.12`). */
function openRow(card: string): string {
  const at = card.indexOf('PlannerWeekScreen.label.12"');
  assert.ok(at > 0, "Open work order label not found");
  const open = card.lastIndexOf("<", card.lastIndexOf("label=", at));
  return card.slice(open, card.indexOf("</Press>", at) + "</Press>".length);
}

describe("Backlog card leads with one action, then a plain row (#823)", () => {
  it("puts the schedule button before the Open work order row", () => {
    const card = backlogCard();
    const button = card.indexOf("<PrimaryButton");
    const row = card.indexOf('PlannerWeekScreen.label.12"');
    assert.ok(button > 0, "schedule button not found");
    assert.ok(button < row, "Choose shift must come before Open work order");
  });

  it("draws Open work order as a plain row, not a centred text link", () => {
    const card = backlogCard();
    assert.doesNotMatch(card, /<TextButton\b/);
    const row = openRow(card);
    assert.match(row, /^<Press\b/);
    assert.match(row, /type="body"/);
    assert.match(row, /colors\.textPrimary/);
    assert.match(row, /name="chevron-right"/);
    assert.match(row, /styles\.openRow\b/);
    assert.doesNotMatch(row, /violet|textAlign|justifyContent/i);
    const style = screen.slice(screen.indexOf("  openRow: {"));
    const block = style.slice(0, style.indexOf("},") + 2);
    assert.match(block, /flexDirection: "row"/);
    assert.match(block, /minHeight: 44/);
    assert.match(block, /borderTopWidth: 1/);
    assert.doesNotMatch(block, /justifyContent|textAlign/);
  });

  it("has one secondary button and no Marigold or Porcelain", () => {
    const card = backlogCard();
    assert.doesNotMatch(card, /ctaPrimary|porcelain/i);
    const buttons = card.match(/<PrimaryButton\b[\s\S]*?\/>/g) ?? [];
    assert.equal(buttons.length, 1);
    assert.match(buttons.join(""), /\btone="secondary"/);
  });
});
