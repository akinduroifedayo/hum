import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Settings › Mail service (#413): the form sits under the page title, so its
// left edge lines up with the title and lede in every layout.

const read = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const mail = read("mail-service.css");
const sites = read("sites.css");

/** The last left padding any rule gives `selector` (alone or in a list). */
const leftPadding = (css: string, selector: string) => {
  let found: string | undefined;
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, selectors = "", body = ""] of bare.matchAll(
    /([^{}]+)\{([^}]*)\}/g,
  )) {
    const list = selectors.split(",").map((s) => s.trim());
    if (!list.includes(selector)) continue;
    const left = body.match(/padding-left: ([^;]+);/)?.[1];
    const padding = body.match(/padding: ([^;]+);/)?.[1];
    if (left) found = left.trim();
    else if (padding) {
      const parts = padding.trim().split(/\s+(?![^(]*\))/);
      found = parts[parts.length === 4 ? 3 : parts.length === 1 ? 0 : 1];
    }
  }
  assert.ok(found, `${selector} sets a left padding`);
  return found;
};

test("the mail form lines up with the page title on a wide screen", () => {
  assert.equal(
    leftPadding(mail, ".mail-form"),
    leftPadding(sites, ".sites-title"),
  );
});

test("the mail form lines up with the page title in the compact layout", () => {
  assert.equal(
    leftPadding(mail, ".is-compact .mail-form"),
    leftPadding(sites, ".is-compact .sites-title"),
  );
});
