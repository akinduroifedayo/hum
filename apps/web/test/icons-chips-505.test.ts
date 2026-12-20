import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// The #505 icons and chips bundle on the web (#638 #645 #646 #647):
// DESIGN.md Hum accents › One primary action, Icons for every status and
// reason (`timer` marks a running timer; never a text glyph) and the
// Asset-tag ID chip.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");

function filesUnder(dir: string, ext: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path, ext);
    return name.endsWith(ext) ? [path] : [];
  });
}
const relative = (path: string) => path.slice(src.length);

/** The `<button …>` element that holds `marker`. */
function buttonAround(source: string, marker: string): string {
  const at = source.indexOf(marker);
  assert.ok(at > 0, `${marker} not found`);
  const start = source.lastIndexOf("<button", at);
  const end = source.indexOf("</button>", at);
  return source.slice(start, end);
}

describe("one primary on the work order: Start timer (#638)", () => {
  const hold = read("work-orders/HoldPanel.tsx");

  it("draws Start timer as the standard secondary beside Change status", () => {
    const button = buttonAround(hold, "{words.startTimer}");
    assert.match(button, /className="hum-btn hum-btn--secondary"/);
    assert.doesNotMatch(button, /hum-btn--primary/);
  });

  it("keeps Stop timer secondary too", () => {
    const button = buttonAround(hold, "{words.stopTimer}\n");
    assert.match(button, /hum-btn--secondary/);
  });
});

describe("a running timer shows the timer icon (#645)", () => {
  const hold = read("work-orders/HoldPanel.tsx");

  it("uses the status pill with the timer icon before Running", () => {
    assert.match(
      hold,
      /<Badge color="outline" icon="timer">\s*\{words\.running\}\s*<\/Badge>/,
    );
  });

  it("drops the unstyled is-cobalt pill everywhere", () => {
    const offenders = [
      ...filesUnder(src, ".tsx"),
      ...filesUnder(src, ".css"),
    ].filter((path) => readFileSync(path, "utf8").includes("is-cobalt"));
    assert.deepEqual(offenders.map(relative), []);
  });
});

describe("planner overload and not-ready marks use the warning icon (#646)", () => {
  // The tiles and Backlog cards moved out of the page into WeekPmTiles (#533).
  const planner = `${read("planner/PlannerWeekPage.tsx")}\n${read("planner/WeekPmTiles.tsx")}`;

  it("draws no text triangle", () => {
    assert.equal(planner.includes("▲"), false);
  });

  it("draws the Hum warning icon in the overload and not-ready marks", () => {
    const delta = planner.match(
      /className="pw-cell-delta">\s*<Icon\s+id="warning"\s+size=\{iconSize\.compact\}\s*\/>/g,
    );
    assert.equal(delta?.length, 3, "each pw-cell-delta leads with the icon");
    const notReady = planner.match(
      /className="pw-not-ready">\s*<Icon\s+id="warning"\s+size=\{iconSize\.compact\}\s*\/>/g,
    );
    // The grid and the agenda share one tile, so one mark serves both.
    assert.equal(notReady?.length, 3, "each pw-not-ready leads with the icon");
  });
});

describe("work order IDs use the Asset-tag ID chip (#647)", () => {
  it("draws the asset cost work order link as hum-tag-id", () => {
    const cost = read("cost/AssetCostSection.tsx");
    // A direct charge has no work order (#1121), so the row reads it once.
    assert.match(cost, /const workOrder = group\.workOrder;/);
    const button = buttonAround(cost, "words.openWorkOrder(workOrder.code)");
    assert.match(button, /className="hum-tag-id"/);
    assert.equal(cost.includes("asset-cost-wo"), false);
  });

  it("removes the local asset-cost-wo chip CSS", () => {
    assert.equal(read("cost.css").includes(".asset-cost-wo"), false);
  });

  it("gives button tag chips a reset and the focus ring in the primitive", () => {
    const rule = read("primitives.css").match(/\nbutton\.hum-tag-id \{[^}]*\}/);
    assert.ok(rule, "primitives.css has no button.hum-tag-id rule");
    assert.match(rule[0], /background: none/);
    assert.match(rule[0], /border: 0/);
    assert.match(
      read("primitives.css"),
      /button\.hum-tag-id:focus-visible \{[^}]*--focus-ring/,
    );
  });

  it("chips work order and asset codes in the audit trail and keeps others mono", async () => {
    const { recordCodeClass } = await import("../src/audit-model.ts");
    assert.equal(typeof recordCodeClass, "function");
    assert.equal(
      recordCodeClass({ table: "work_order", code: "WO-1042" }),
      "hum-tag-id",
    );
    assert.equal(
      recordCodeClass({ table: "asset", code: "AST-0187" }),
      "hum-tag-id",
    );
    assert.equal(recordCodeClass({ table: "location", code: "L3" }), "is-mono");
    assert.equal(recordCodeClass({ table: "site", code: "PH" }), "is-mono");
  });

  it("chips a timer or other child row by the record its code belongs to (#647)", async () => {
    const { recordCodeClass } = await import("../src/audit-model.ts");
    // A timer row is work_order_time carrying its work order's code.
    assert.equal(
      recordCodeClass({
        table: "work_order_time",
        code: "WO-1042",
        codeTable: "work_order",
      }),
      "hum-tag-id",
    );
    assert.equal(
      recordCodeClass({
        table: "meter_reading",
        code: "AST-0187",
        codeTable: "asset",
      }),
      "hum-tag-id",
    );
    // A document on a location keeps the location code mono.
    assert.equal(
      recordCodeClass({ table: "document", code: "L3", codeTable: "location" }),
      "is-mono",
    );
  });

  it("renders audit codes through recordCodeClass, never a bare mono span", () => {
    for (const file of ["audit/AuditTrailPage.tsx", "audit/EntryRail.tsx"]) {
      const source = read(file);
      assert.equal(
        source.includes('<span className="is-mono">{entry.code}</span>'),
        false,
        `${file} still prints entry.code as bare mono`,
      );
      assert.match(
        source,
        /<span className=\{recordCodeClass\(entry\)\}>\s*\{entry\.code\}\s*<\/span>/,
        `${file} does not use recordCodeClass`,
      );
    }
  });

  it("keeps the 14px warning box when a not-ready label wraps", () => {
    const css = read("planner-week.css");
    assert.match(css, /\.pw-not-ready > \.shell-icon \{[^}]*flex-shrink: 0;/);
  });

  it("keeps the tag ID chip at its 500 weight on a matched audit row", () => {
    const css = read("audit.css");
    assert.doesNotMatch(css, /\.audit-record\.is-match \.hum-tag-id/);
  });
});
