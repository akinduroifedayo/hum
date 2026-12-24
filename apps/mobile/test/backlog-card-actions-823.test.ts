import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const screen = readFileSync(
  new URL("../src/work-orders/WeekBacklogSheet.tsx", import.meta.url),
  "utf8",
);

function backlogRow(): string {
  const start = screen.indexOf("function BacklogRow(");
  assert.ok(start > 0, "Backlog row not found");
  return screen.slice(start, screen.indexOf("\n}\n", start));
}

function openRowComponent(): string {
  const start = screen.indexOf("function BacklogOpenRow(");
  assert.ok(start > 0, "BacklogOpenRow not found");
  return screen.slice(start, screen.indexOf("\n}\n", start));
}

// #1359: the Backlog is one panel of rows and a row's action is text in the
// link colour (DESIGN.md › Planner’s week › Backlog), so it is a TextButton at
// the row's start now, not a filled secondary on every card. The order and
// `Open work order` as a plain row of its own are as #823 left them.
describe("Backlog row leads with one action, then a plain row (#823)", () => {
  it("puts the schedule button before the Open work order row", () => {
    const entry = backlogRow();
    const button = entry.indexOf("<TextButton");
    const row = entry.indexOf('PlannerWeekScreen.label.12"');
    assert.ok(button > 0, "schedule button not found");
    assert.ok(button < row, "Choose shift must come before Open work order");
  });

  it("draws Open work order as a plain row, not a centred text link", () => {
    const entry = backlogRow();
    assert.match(
      entry,
      /<BacklogOpenRow\s+label=\{t\(\s*"mobile\.work-orders\.PlannerWeekScreen\.PlannerWeekScreen\.label\.12"/,
    );
    const row = openRowComponent();
    assert.match(row, /<Press\b/);
    assert.match(row, /type="body"/);
    assert.match(row, /colors\.textPrimary/);
    assert.match(row, /name="chevron-right"/);
    assert.match(row, /touchTarget\[platform\]\.size/);
    assert.doesNotMatch(row, /violet|textAlign|justifyContent/i);
    const style = screen.slice(screen.indexOf("  openRow: {"));
    const block = style.slice(0, style.indexOf("},") + 2);
    assert.match(block, /flexDirection: "row"/);
    // The panel draws the lines, between one piece of work and the next.
    assert.doesNotMatch(block, /border/);
    assert.doesNotMatch(block, /justifyContent|textAlign/);
  });

  it("keeps the chevron beside the label's first line when it wraps", () => {
    const row = openRowComponent();
    assert.match(row, /onTextLayout=/);
    assert.match(row, /firstLineHeight - iconSize\.compact/);
    const style = screen.slice(screen.indexOf("  openRow: {"));
    const block = style.slice(0, style.indexOf("},") + 2);
    assert.match(block, /alignItems: "flex-start"/);
  });

  it("has one text action and no filled button", () => {
    const entry = backlogRow();
    assert.doesNotMatch(entry, /ctaPrimary|porcelain|<PrimaryButton\b/i);
    const actions = entry.match(/<TextButton\b[\s\S]*?\/>/g) ?? [];
    assert.equal(actions.length, 1);
    assert.match(actions.join(""), /\balign="start"/);
  });
});
