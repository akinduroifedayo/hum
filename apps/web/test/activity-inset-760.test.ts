import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Activity on a narrow screen (#760): on the compact person page the Activity
// section sits in `.people-body`, outside `.person-page`, so it has to carry the
// page gutter and width cap itself or it runs edge to edge and clips.

const read = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const css = ["audit.css", "people.css", "sites.css"].map(read).join("\n");

/** Every declaration any rule gives `selector`, later rules winning. */
const declarations = (selector: string) => {
  const found: Record<string, string> = {};
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, selectors = "", body = ""] of bare.matchAll(
    /([^{}]+)\{([^}]*)\}/g,
  )) {
    const list = selectors.split(",").map((s) => s.trim());
    if (!list.includes(selector)) continue;
    for (const [, prop = "", value = ""] of body.matchAll(
      /([a-z-]+)\s*:\s*([^;]+);/g,
    )) {
      found[prop] = value.trim();
    }
  }
  return found;
};

test("compact person Activity uses the person page gutter", () => {
  const section = declarations(".people-body > .audit-record-section");
  assert.equal(section["margin-inline"], "var(--people-gutter)");
});

test("compact person Activity spans the uncapped compact person page", () => {
  // Compact lifts the person page cap; Activity must not keep one or it ends
  // short of the page at 800-1279 px (Ink, #772 review).
  assert.equal(
    declarations(
      ".is-compact :is(.person-page, .person-added, .add-person, .people-offline)",
    )["max-width"],
    "none",
  );
  const section = declarations(".people-body > .audit-record-section");
  assert.equal(section["max-width"], undefined);
});

test("the site panel keeps its own 16px Activity inset", () => {
  assert.equal(
    declarations(".site-panel .audit-record-section")["margin-inline"],
    "var(--space-lg)",
  );
});
