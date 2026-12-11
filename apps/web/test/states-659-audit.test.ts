import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// DESIGN.md Empty, Loading, Error and Offline › Empty (whole view): the Audit
// trail's empty ledger takes the Plate scene in light like every other whole
// view, and a search with no match stays text only (Probe on main 6f36106e,
// #659). Tests can't import .tsx, so these read the page's source.

const page = readFileSync(
  new URL("../src/audit/AuditTrailPage.tsx", import.meta.url),
  "utf8",
);
const start = page.indexOf(
  'state.status === "loaded" && state.entries.length === 0',
);
const emptyBlock = page.slice(start, page.indexOf(") : phone ? (", start));

describe("Audit trail empty (whole view) (#659)", () => {
  it("finds the empty-ledger branch", () => {
    assert.ok(start > 0 && emptyBlock.length > 0);
  });

  it("a site with no entries shows the Plate scene; filters that match none are text only (#822)", () => {
    assert.match(
      page,
      /import \{[^}]*\bEmptyView\b[^}]*\} from "\.\.\/shell\/States\.tsx"/,
    );
    assert.match(
      emptyBlock,
      /<EmptyView\s+art=\{empty\.kind === "new" \? "plate" : undefined\}/,
    );
    assert.match(emptyBlock, /title=\{empty\.title\}/);
    assert.match(emptyBlock, /body=\{empty\.body\}/);
    // Filters lead with their reset; a brand-new ledger has no action.
    assert.match(emptyBlock, /words\.clearFilters/);
  });

  it("a search with no match stays text only, with Clear search", () => {
    const search = emptyBlock.slice(
      emptyBlock.indexOf('empty.kind === "search"'),
    );
    const textOnly = search.slice(0, search.indexOf("<EmptyView"));
    assert.match(textOnly, /audit-state-title/);
    assert.match(textOnly, /words\.clearSearch/);
    assert.doesNotMatch(textOnly, /state-plate|art="plate"/);
  });
});
