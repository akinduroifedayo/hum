import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  filtersBeyondTab,
  queueTab,
  tabFilters,
} from "../src/work-orders/queue-tabs.ts";
import { initialQueue } from "../src/work-orders-model.ts";

const read = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const page = read("work-orders/WorkOrdersPage.tsx");
const pane = read("work-orders/QueuePane.tsx");
const rows = read("work-orders/QueueRows.tsx");
const css = read("look-work-orders.css");

describe("The new list's tabs", () => {
  it("reads back the tab it was asked for", () => {
    for (const tab of ["open", "waiting", "progress"] as const)
      assert.equal(queueTab("open", tabFilters(tab, initialQueue)), tab);
    assert.equal(queueTab("closed", initialQueue), "closed");
  });

  it("keeps the person's other choices when the tab changes", () => {
    const mine = { ...initialQueue, mine: true };
    assert.equal(tabFilters("waiting", mine).mine, true);
  });

  it("doesn't count a tab as a filter to clear", () => {
    for (const tab of ["open", "waiting", "progress"] as const)
      assert.equal(
        filtersBeyondTab("open", tabFilters(tab, initialQueue), []),
        false,
      );
  });

  it("counts a priority, a status, Mine and Unplanned as filters", () => {
    assert.equal(filtersBeyondTab("open", initialQueue, [1]), true);
    for (const chosen of [
      { ...initialQueue, statuses: ["on_hold" as const] },
      { ...initialQueue, mine: true },
      { ...initialQueue, unplanned: true },
    ])
      assert.equal(filtersBeyondTab("open", chosen, []), true);
  });
});

describe("The new list beside the record", () => {
  it("replaces the drawer, its scrim and its open button only behind the switch", () => {
    assert.match(page, /const tray = next \? \(\s*<QueuePane/);
    assert.match(page, /\{next \? null : \(\s*<div\s+className=\{`tray-scrim/);
    assert.match(page, /\{next && !listBeside \? null : \(\s*<aside/);
  });

  it("keeps the boards, search, filters and New work order in reach", () => {
    assert.match(page, /boards=\{boardSwitch\(null\)\}/);
    assert.match(page, /onNew=\{\s*mayCreate/);
    for (const part of ["{search}", "{boards}", "<QueueControls", "<SortMenu"])
      assert.ok(pane.includes(part), part);
  });

  it("gives the pager and the arrow keys the list's own order", () => {
    assert.match(page, /const listOrders = listBeside \? queue\.orders/);
    assert.match(page, /pagerOf\(\s*listOrders,/);
    assert.match(page, /rows=\{\{\s*\.\.\.queue,/);
  });

  it("stops the record on screen acting while another is on its way", () => {
    assert.equal(page.match(/inert=\{arrows\.waiting\}/g)?.length, 3);
  });

  it("gives no count it hasn't loaded", () => {
    assert.match(pane, /const counted = !first && !missing;/);
  });

  it("makes Tab stop on one row, and fills the record on screen", () => {
    assert.match(rows, /tabIndex=\{order\.id === tabRow \? 0 : -1\}/);
    assert.match(rows, /aria-current=\{current \? "true" : undefined\}/);
  });

  it("shows the list at 376, 340 and 300 CSS px", () => {
    for (const width of ["376px", "340px", "300px"])
      assert.ok(css.includes(`--nq-list: ${width}`), width);
  });
});

describe("The new look's styles", () => {
  it("sit under the switch, every rule", () => {
    const selectors = css
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .match(/[^{};]+(?=\{)/g);
    const outside = selectors
      ?.map((selector) => selector.trim())
      .filter(
        (selector) =>
          !selector.startsWith("@") &&
          !/^(from|to|\d+%)$/.test(selector) &&
          !selector.includes('[data-look="next"]'),
      );
    assert.deepEqual(outside, []);
  });
});
