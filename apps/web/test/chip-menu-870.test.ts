import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  chipKey,
  closesOnPick,
  focusOnOpen,
  openAfterPress,
  searchEscape,
} from "../src/audit/chip-menu.ts";

// #870: the filter chip menu runs on the shared Popover and Menu rows, and
// keeps its own contents rules (DESIGN.md › Menus and action pop-ups (web) ›
// Keys and focus).

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

describe("filter chip menu rules", () => {
  it("opens from the chip on Enter, Space or ↓", () => {
    assert.equal(chipKey("Enter"), "press");
    assert.equal(chipKey(" "), "press");
    assert.equal(chipKey("ArrowDown"), "open");
    assert.equal(chipKey("ArrowUp"), null);
    assert.equal(chipKey("a"), null);
  });

  it("a press on the chip toggles the menu, even after it shut on pointer down", () => {
    assert.equal(openAfterPress(null, false), true, "a key opens it");
    assert.equal(openAfterPress(false, false), true, "a click opens it");
    assert.equal(openAfterPress(true, true), false, "a click shuts it");
    assert.equal(
      openAfterPress(true, false),
      false,
      "focus left the menu on pointer down and shut it: the click keeps it shut",
    );
  });

  it("a single choice shuts the menu on pick; a multiple choice stays open", () => {
    assert.equal(closesOnPick("single"), true);
    assert.equal(closesOnPick("multiple"), false);
  });

  it("opens on the first row, or on the search field when there is one", () => {
    assert.equal(focusOnOpen(false), "first-row");
    assert.equal(focusOnOpen(true), "search");
  });

  it("the first Escape in the Person search clears the words; a later one shuts it", () => {
    assert.equal(searchEscape("ash"), "clear-query");
    assert.equal(searchEscape(""), "close");
  });
});

describe("filter chip menu call sites", () => {
  it("each chip says whether it is a single or a multiple choice", () => {
    const sites: Record<string, { single: number; multiple: number }> = {
      "audit/AuditTrailPage.tsx": { single: 4, multiple: 1 },
      "delivery-log/DeliveryLogPage.tsx": { single: 4, multiple: 1 },
      "conflicts/ReviewQueue.tsx": { single: 1, multiple: 0 },
      "work-orders/WorkOrdersPage.tsx": { single: 0, multiple: 1 },
    };
    for (const [path, want] of Object.entries(sites)) {
      const source = read(path);
      const chips = [...source.matchAll(/<ChipMenu\b[\s\S]*?\n\s*>/g)].map(
        ([chip]) => chip,
      );
      const count = (choice: string) =>
        chips.filter((chip) => chip.includes(`choice="${choice}"`)).length;
      assert.deepEqual(
        { single: count("single"), multiple: count("multiple") },
        want,
        path,
      );
    }
  });

  it("the Person search clears its words on the first Escape and keeps the menu", () => {
    const source = read("delivery-log/DeliveryLogPage.tsx");
    const person = source.slice(source.indexOf("function PersonMenu("));
    assert.match(
      person,
      /searchEscape\(query\) !== "clear-query"\)\s*return;\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*setQuery\(""\);/,
    );
    assert.match(person, /<ChipMenuRows search /);
    assert.match(person, /words\.filter\.searching\(\)/);
    assert.match(person, /words\.filter\.noPeople\(\)/);
  });

  it("the chip opens on ↓ and the rows close by the chip's choice", () => {
    const source = read("audit/AuditTrailPage.tsx");
    assert.match(source, /chipKey\(e\.key\) !== "open"/);
    assert.match(
      source,
      /if \(closesOnPick\(menu\.choice\)\) menu\.close\(\);/,
    );
    assert.match(
      source,
      /focusOnOpen\(search\) === "first-row" \? "first" : false/,
    );
  });
});
