import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { cssRules } from "./css-rules.ts";

// #821 (X1): a web title block is the eyebrow or ID above, the one Barlow
// title (26px; the planner's 24px), then the facts under it.

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const rule = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `${selector} has a rule`);
  return css.slice(at, css.indexOf("}", at));
};

describe("web titles in Barlow at their sizes (#821)", () => {
  it("the work order record title is Barlow, not Geist", () => {
    const title = rule(read("work-orders.css"), ".wo-title");
    assert.match(title, /font-family: var\(--type-title-page-family\);/);
    assert.match(title, /font-size: var\(--type-title-page-size\);/);
  });

  it("the planner's title is 24px, capped like every title, on all three states", () => {
    const title = rule(
      read("planner-week.css"),
      ".hum-type-title-page.pw-title",
    );
    assert.match(title, /font-size: min\(1\.5rem, 40px\);/);
    const page = read("planner/PlannerWeekPage.tsx");
    assert.equal(
      [...page.matchAll(/<h1 className="hum-type-title-page pw-title">/g)]
        .length,
      3,
    );
  });
});

describe("the Conflict Inbox title follows the visible screen (#821)", () => {
  it("uses a display heading on a pushed record and a section heading beside the inbox tray", () => {
    const sheet = read("conflicts/SheetParts.tsx");
    assert.match(
      sheet,
      /return pushed \? \(\s*<h1 id=\{id\} className="inbox-sheet-title hum-type-title-page">[\s\S]*?\) : \(\s*<h2 id=\{id\} className="inbox-sheet-title">/,
    );
    assert.match(
      read("conflicts/RefusalSheet.tsx"),
      /<SheetTitle pushed=\{headless\}>/,
    );
    assert.match(
      read("conflicts/ReviewQueue.tsx"),
      /<SheetTitle id=\{[^\n]+\} pushed=\{headless\}>/,
    );
    const page = read("conflicts/ConflictInboxPage.tsx");
    assert.match(page, /<SheetTitle id=\{[^\n]+\} pushed=\{headless\}>/);
    assert.match(page, /<LateSheet[\s\S]*?pushed=\{compact\}/);
    assert.match(page, /<SheetTitle pushed=\{pushed\}>/);
  });
});

describe("the asset's head: title, then one line under it (#821, #1354)", () => {
  const page = read("locations/AssetPage.tsx");
  const block = page.slice(
    page.indexOf('<div className="asset-record-title">'),
    page.indexOf("asset-photo-failed"),
  );

  it("puts the code and its mark, the state, then the facts under the title", () => {
    const title = block.indexOf(
      '<h1 className="hum-type-title-page loc-name">',
    );
    const line = block.indexOf('<ul className="asset-record-line">');
    const code = block.indexOf("{row.code}");
    const codeMark = block.indexOf('mark("code")');
    const state = block.indexOf("<AssetStatePill");
    const facts = block.indexOf("{facts.map((fact) => (");
    assert.ok(title >= 0 && line > title, block);
    assert.ok(code > line && codeMark > code, block);
    assert.ok(state > codeMark && facts > state, block);
  });

  it("gives each fact its own item, so none leaves a stray ·", () => {
    assert.match(block, /<li key=\{fact\}>\{fact\}<\/li>/);
    assert.match(page, /\]\.filter\(\(fact\) => fact !== undefined\);/);
    assert.doesNotMatch(block, / · /);
  });
});

describe("work order and request title facts (#821)", () => {
  it("keeps the whole work order title in the record at every width", () => {
    const rules = cssRules(read("work-orders.css")).filter(({ selectors }) =>
      selectors.includes(".nq-record-title .wo-title"),
    );
    assert.ok(rules.length);
    for (const { declarations } of rules) {
      for (const [property, value] of declarations) {
        if (property.endsWith("line-clamp")) assert.equal(value, "none");
        if (property === "overflow") assert.equal(value, "visible");
      }
    }
  });

  it("shows the work order's title, then its ID, status, priority and finish on one line", () => {
    const panels = read("work-orders/RecordPanels.tsx");
    const start = panels.indexOf('<div className="nq-record-title">');
    const block = panels.slice(start, panels.indexOf("</div>", start));
    const at = [
      '<h1 className="wo-title"',
      '<p className="nq-record-meta">',
      "{codeOf(order)}",
      "<StatusPill status={order.status}",
      "{header.chip}",
      ": header.finish}",
    ].map((part) => block.indexOf(part));
    assert.ok(
      at.every((place) => place >= 0),
      block,
    );
    assert.deepEqual(
      at,
      at.toSorted((a, b) => a - b),
    );
  });

  it("names the page Requests until a selected request has the title", () => {
    const page = read("requests/TriagePage.tsx");
    assert.match(
      page,
      /\{showingRequest \? null : <h1 className="sr-only">\{words\.requests\}<\/h1>\}/,
    );
    assert.match(
      page,
      /<h2 className="tray-title">\s*<span className="hum-type-title-section">\s*\{words\.requests\}/,
    );
    assert.match(page, /:\s*showingRequest \? \(\s*<RequestSheet/);
    // The person's own words are the request's title (Records, Request).
    assert.match(
      read("requests/RequestRecord.tsx"),
      /<h1 className="rq-words" id=\{textId\}>\s*\{request\.description\}\s*<\/h1>/,
    );
    assert.match(page, /<RequestRecord\b/);
    assert.equal(page.match(/<h1\b/g)?.length, 1);
  });

  it("sets a request's words as text, 16/24, over the shell's title rule", () => {
    // One class alone loses to `.shell h1`, the look of a page's title.
    const rules = readdirSync(new URL("../src/", import.meta.url))
      .filter((name) => name.endsWith(".css"))
      .flatMap((name) => cssRules(read(name)))
      .filter(({ within }) => within.length === 0);
    const weight = (selector: string) =>
      (selector.match(/\./g)?.length ?? 0) * 10 +
      (/\bh1$/.test(selector) ? 1 : 0);
    const winner = (property: string) =>
      rules
        .flatMap(({ selectors, declarations }) =>
          selectors
            .filter((selector) =>
              /^(?:h1|\.shell h1|(?:.* )?\.rq-words)$/.test(selector),
            )
            .flatMap((selector) =>
              declarations
                .filter(([name]) => name === property)
                .map(([, value]) => ({ value, weight: weight(selector) })),
            ),
        )
        .reduce((best, next) => (next.weight >= best.weight ? next : best))
        .value;
    assert.equal(winner("font-size"), "16px");
    assert.equal(winner("line-height"), "24px");
    assert.equal(winner("letter-spacing"), "0");
  });

  it("keeps the request detail and compact rail keys distinct", () => {
    const page = read("requests/TriagePage.tsx");
    assert.match(page, /<RequestRail\s+key=\{\x60rail-\$\{current\.id\}\x60\}/);
    assert.match(page, /<RequestSheet\s+key=\{current\.id\}/);
  });
});

describe("Sites and Audit Trail counts are facts below their headings (#821)", () => {
  it("keeps the Sites count out of the heading's accessible name", () => {
    const page = read("sites/SitesPage.tsx");
    assert.match(
      page,
      /<h1 className="hum-type-title-page">\{sitesCopy\.sites\}<\/h1>\s*\{count === null \? null : \(\s*<p className="hum-type-meta sites-count">\{count\}<\/p>/,
    );
  });

  it("keeps the Audit Trail count in the subtitle", () => {
    const page = read("audit/AuditTrailPage.tsx");
    assert.match(
      page,
      /<h1 className="hum-type-title-page">\{words\.auditTrail\}<\/h1>\s*<p className="hum-type-meta audit-subtitle">[\s\S]*?\{countText\(state, applied, asOf\)\}[\s\S]*?<\/p>/,
    );
  });
});
