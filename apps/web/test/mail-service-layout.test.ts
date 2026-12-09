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

/** Every declaration any rule gives `selector`, later rules winning. */
const declarations = (css: string, selector: string) => {
  const found: Record<string, string> = {};
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, selectors = "", body = ""] of bare.matchAll(
    /([^{}]+)\{([^}]*)\}/g,
  )) {
    if (
      !selectors
        .split(",")
        .map((s) => s.trim())
        .includes(selector)
    )
      continue;
    for (const [, name = "", value = ""] of body.matchAll(
      /([a-z-]+):\s*([^;]+);/g,
    ))
      found[name] = value.trim();
  }
  return found;
};

// DESIGN.md Settings › Mail service, narrow web: "buttons full width with
// Save first", so Cancel never wraps onto a short line of its own.
test("the form's buttons stack full width, Save first, in the compact layout", () => {
  const row = declarations(mail, ".is-compact .mail-buttons");
  assert.equal(row["flex-direction"], "column");
  assert.equal(row["align-items"], "stretch");
  const page = readFileSync(
    new URL("../src/mail-service/MailServicePage.tsx", import.meta.url),
    "utf8",
  );
  const buttons = page.slice(page.indexOf('className="mail-buttons"'));
  assert.ok(
    buttons.indexOf("hum-btn--primary") < buttons.indexOf("hum-btn--secondary"),
    "Save comes first",
  );
});

// DESIGN.md Dialogs (web) (#654 #656 #679, built in #709) and Mail service ›
// Turning it off: the confirm is the shared 480px Modal, Keep mail service
// takes focus, the confirm is the one destructive fill, and focus returns.
test("Turn off… confirms in the shared 480px dialog frame", () => {
  const page = read("mail-service/MailServicePage.tsx");
  const start = page.indexOf("function TurnOffDialog");
  assert.ok(start >= 0, "the confirm is its own dialog component");
  const dialog = page.slice(start);
  assert.match(dialog, /<Modal\s[^>]*?width=\{480\}/s);
  assert.match(dialog, /title=\{words\.confirmTitle\(\)\}/);
  assert.match(dialog, /keepRef\.current\?\.focus\(\)/);
  assert.match(dialog, /className="hum-btn is-destructive"/);
  assert.match(dialog, /note=\{[\s\S]*?words\.turnOffFailed\(\)/);
  assert.doesNotMatch(page, /\.showModal\(\)/);
  assert.doesNotMatch(page, /turnOffRef\.current\?\.focus\(\)/);
  assert.doesNotMatch(mail, /--dialog-title-size/);
});
