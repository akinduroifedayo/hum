import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #886 item 1: a tray heading is Section title type, and its count sits on
// the heading's baseline in Telemetry mono 13px, never a subscript.

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const rule = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `${selector} has a rule`);
  return css.slice(at, css.indexOf("}", at));
};

const trays = [
  "work-orders/WorkOrdersPage.tsx",
  "requests/TriagePage.tsx",
  "shell/Tray.tsx",
  "asset-types/AssetTypesPage.tsx",
];

describe("tray heading counts (#886 item 1)", () => {
  it("the count is Telemetry mono 13px / 500, tabular, muted, on the baseline", () => {
    const count = rule(read("shell.css"), ".tray-count");
    assert.match(count, /font-family: var\(--type-telemetry-family\);/);
    assert.match(count, /font-size: 13px;/);
    assert.match(count, /font-weight: 500;/);
    assert.match(count, /font-variant-numeric: tabular-nums;/);
    assert.match(count, /color: var\(--text-muted\);/);
    assert.match(count, /vertical-align: baseline;/);
    assert.doesNotMatch(count, /--type-meta-size/);
  });

  for (const path of trays) {
    it(`${path}: the name and its count share one Section title element`, () => {
      const page = read(path);
      const head = page.slice(page.indexOf('className="tray-head"'));
      const at = head.indexOf("tray-count");
      assert.ok(at > 0, "the tray head draws a count");
      const opener = head.lastIndexOf("hum-type-title-section", at);
      assert.ok(opener > 0, "the count sits inside a Section title element");
      const between = head.slice(opener, at);
      assert.doesNotMatch(
        between,
        /<\/(h2|span)>/,
        "no element closes between the heading type and the count",
      );
    });
  }
});
