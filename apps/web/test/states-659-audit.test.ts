import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// DESIGN.md, Registers and lists: a ledger with nothing in it says so in words,
// and one with nothing that matches keeps its heads, one line and Clear filters.
// Neither takes a scene (#822, #1353). Tests can't import .tsx, so these read
// the page's source.

const page = readFileSync(
  new URL("../src/audit/AuditTrailPage.tsx", import.meta.url),
  "utf8",
);
const between = (from: string, to: string) => {
  const start = page.indexOf(from);
  const end = page.indexOf(to, start);
  assert.ok(start > 0 && end > start, `finds ${from}`);
  return page.slice(start, end);
};

describe("Audit trail with nothing to list (#659)", () => {
  it("a site with no entries is words only, with no action (#822)", () => {
    const block = between(") : nothing && !noMatch ? (", ") : phone ? (");
    assert.match(
      block,
      /<EmptyView\s+className="audit-state"\s+title=\{empty\.title\}\s+body=\{empty\.body\}\s+\/>/,
    );
    assert.doesNotMatch(page, /art="plate"|art=\{/);
  });

  it("a search or filters with no match say so in one line, with Clear filters", () => {
    const block = between("const noMatch =", ") : null;");
    assert.match(block, /nothing && empty\.kind !== "new"/);
    assert.match(block, /audit-state-title">\{empty\.title\}/);
    assert.match(block, /onClick=\{\(\) => set\(\{ \.\.\.NO_FILTERS \}\)\}/);
    assert.match(block, /words\.clearFilters/);
    assert.doesNotMatch(block, /empty\.body|EmptyView/);
  });

  it("nothing that matches keeps the table's column heads", () => {
    assert.match(page, /<\/table>\s*\)\}\s*\{phone \? null : noMatch\}/);
  });
});
