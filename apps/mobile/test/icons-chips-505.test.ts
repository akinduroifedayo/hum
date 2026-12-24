import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// The #505 icons and chips bundle on phones (#638 #645 #646 #647):
// DESIGN.md Hum accents › One primary action, Icons for every status and
// reason (`timer` marks a running timer; never a text glyph), the
// Asset-tag ID chip, and People & Roles › Locked badge.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

/** The source of `function name(` up to the next top-level function. */
function fn(source: string, name: string): string {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} not found`);
  const next = source.slice(start + 1).search(/\n(?:export )?function /);
  return next < 0 ? source.slice(start) : source.slice(start, start + 1 + next);
}

describe("one primary on the work order: Start timer (#638)", () => {
  const strip = fn(read("../src/work-orders/HoldPanel.tsx"), "TimeStrip");

  it("keeps the blue primary out of the Time worked strip", () => {
    assert.doesNotMatch(strip, /ctaPrimaryBg|ctaPrimaryFg|<PrimaryButton/);
    assert.doesNotMatch(strip, /<ActionButton/);
  });

  it("draws the strip's buttons with the secondary button look", () => {
    const start = strip.indexOf('PhoneTimeStrip.label")');
    assert.ok(start > 0);
    const open = strip.lastIndexOf("<StepButton", start);
    assert.ok(open > 0);
    assert.doesNotMatch(strip.slice(open, start + 400), /tone=/);
    assert.match(
      fn(read("../src/work-orders/step-blocks.tsx"), "StepButton"),
      /<ActionButton[^>]*tone="secondary"/,
    );
  });
});

describe("a running timer shows the timer icon (#645)", () => {
  const strip = fn(read("../src/work-orders/HoldPanel.tsx"), "TimeStrip");

  it("says Running with the timer icon, not cobalt text", () => {
    assert.match(
      strip,
      /<StatusLine\s+icon=\{person\.running \? "timer" : "pause"\}/,
    );
    assert.doesNotMatch(strip, /colors\.focus/);
  });
});

// Over its hours warns and never blocks, so its words are amber with the
// icon, as on web (#1359, DESIGN.md › Planner’s week); red is for refusals.
describe("planner overload uses the warning icon (#646)", () => {
  const planner = read("../src/work-orders/PlannerWeekScreen.tsx");

  it("draws no text triangle", () => {
    assert.equal(planner.includes("▲"), false);
  });

  it("leads the over-capacity line with the Hum warning icon", () => {
    assert.match(
      planner,
      /<StatusLine\s+icon="warning"\s+label=\{overText\(agenda\.day\.excessHours\)\}\s+color=\{colors\.amberText\}/,
    );
  });
});

describe("work order IDs use RecordTag (#647)", () => {
  it("chips the work order code in the asset cost rollup", () => {
    const row = fn(read("../src/cost/AssetCostRollup.tsx"), "GroupRow");
    // A direct charge has no work order (#1121), so the row reads it once.
    assert.match(row, /const workOrder = group\.workOrder;/);
    assert.match(
      row,
      /\{workOrder\?\.code \? \(\s*<RecordTag code=\{workOrder\.code\} \/>/,
    );
  });

  it("chips the code in the Inbox's decided row and row code", () => {
    const inbox = read("../src/inbox/InboxTab.tsx");
    const decided = fn(inbox, "DecidedRow");
    // The decided row goes through RowCode so a location code stays mono.
    assert.doesNotMatch(decided, /<RecordTag /);
    assert.match(
      decided,
      /<RowCode\s+code=\{item\.record\.code\}\s+table=\{item\.record\.table/,
    );
    assert.doesNotMatch(decided, /item\.record\?\.code, lateName/);
    assert.match(fn(inbox, "RowCode"), /<RecordTag code=\{code\} \/>/);
    assert.match(
      fn(inbox, "RowCode"),
      /table === "work_order" \|\| table === "asset"/,
      "only work order and asset codes are tag chips, as on web",
    );
  });

  it("chips the code on the work order's reading list", () => {
    const list = fn(
      read("../src/documents/WorkOrderDocuments.tsx"),
      "ReadingListScreen",
    );
    assert.match(list, /<RecordTag code=\{code\} \/>/);
  });
});
