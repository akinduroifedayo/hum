import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #723: Manage › Notifications uses the Labour and cost settings frame, and
// its heading, which takes focus from code on load, shows no focus ring.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../src/notifications/NotificationSettingsPage.tsx");
const labour = read("../src/labour/LabourSettingsPage.tsx");
const css = read("../src/notifications.css");

/** The CSS declarations of every rule whose selector list matches `pick`. */
const declarations = (sheet: string, pick: (selector: string) => boolean) =>
  [...sheet.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors = ""]) =>
      selectors
        .split(",")
        .map((s) => s.trim())
        .some(pick),
    )
    .map(([, , body = ""]) => body.trim());

describe("Manage › Notifications uses the settings page frame (#723)", () => {
  it("shows the breadcrumb Manage › Notifications in a sheet header, like Labour and cost", () => {
    const crumbs =
      /<header className="sheet-head[^"]*">\s*<ol className="sheet-crumbs is-chevron at-crumbs">\s*<li>\s*<button type="button" className="at-crumb" onClick=\{onBack\}>\s*\{copy\.manage\}\s*<\/button>\s*<\/li>\s*<li aria-current="page">\{words\.title\}<\/li>\s*<\/ol>/;
    assert.match(page, crumbs);
    assert.match(page, /import \{ copy \} from "\.\.\/shell-model\.ts";/);
    // The same crumb markup Labour and cost uses.
    assert.match(
      labour,
      /<ol className="sheet-crumbs is-chevron at-crumbs">\s*<li>\s*<button type="button" className="at-crumb"/,
    );
  });

  it("gives the site page a left-aligned page title, not a row-title-size heading", () => {
    assert.match(
      page,
      /<h1\s+ref=\{heading\}\s+tabIndex=\{-1\}\s+className=\{\s*mode === "site" \? "hum-type-title-page"/,
    );
    // Nothing shrinks the page title back to the section size.
    for (const body of declarations(
      css,
      (s) => /\bh1\b/.test(s) && !s.includes("notif-settings-personal"),
    ).filter((b) => b.includes("font-size"))) {
      assert.doesNotMatch(body, /--type-title-section-size/);
    }
  });

  it("puts the site body at the page inset, not in a centred 720px column", () => {
    assert.match(
      page,
      /mode === "site"\s*\?\s*"notif-settings notif-settings-body"/,
    );
    const body = declarations(css, (s) => s === ".notif-settings-body").join(
      ";",
    );
    assert.match(body, /padding:\s*var\(--space-lg\) var\(--space-2xl\)/);
    assert.doesNotMatch(body, /margin:\s*0 auto/);
  });

  it("keeps the personal page's back button and column", () => {
    assert.match(
      page,
      /"notif-page-column notif-settings notif-settings-personal"/,
    );
    assert.match(page, /className="notif-text-btn notif-back"/);
  });
});

describe("the settings heading draws no focus ring on load (#723)", () => {
  it("removes the outline from the code-focused heading on both pages", () => {
    const rules = declarations(css, (s) =>
      /^\.notif-settings h1\[tabindex="-1"\]:focus$/.test(s),
    );
    assert.equal(rules.length, 1, "one rule for the heading's focus");
    assert.match(rules[0] ?? "", /outline:\s*none/);
    // The heading still takes focus from code, so screen readers land on it.
    assert.match(page, /heading\.current\?\.focus\(\)/);
  });
});
