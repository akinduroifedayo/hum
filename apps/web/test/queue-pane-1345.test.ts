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
const css = read("work-orders.css");

describe("The list's tabs", () => {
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

describe("The list beside the record", () => {
  it("is the queue pane, drawn only where there is room for it", () => {
    assert.match(page, /const tray = \(\s*<QueuePane/);
    assert.match(page, /\{listBeside \? \(\s*<aside/);
  });

  it("keeps the boards, search, filters and New work order in reach", () => {
    assert.match(page, /boards=\{boardSwitch\(/);
    assert.match(page, /onNew=\{\s*mayCreate/);
    for (const part of ["{search}", "{boards}", "<QueueControls", "<SortMenu"])
      assert.ok(pane.includes(part), part);
  });

  it("stops the record on screen acting while another is on its way", () => {
    assert.equal(page.match(/inert=\{arrows\.waiting\}/g)?.length, 3);
  });

  it("gives no count it hasn't loaded", () => {
    assert.match(pane, /const counted = !first && !missing;/);
  });

  it("gives no count it hasn't loaded in the full table either (#1363)", () => {
    assert.match(
      page,
      /const counted =\s*list\.kind === "loaded" \|\| \(list\.kind === "failed" && list\.view !== null\);/,
    );
    assert.match(
      page,
      /aria-label=\{counted \? `\$\{label\} \$\{count\}` : label\}/,
    );
    assert.match(
      page,
      /\{counted \? <span className="register-count">\{count\}<\/span> : null\}/,
    );
    assert.match(page, /\{!counted\s*\? null\s*: filtered/);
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
