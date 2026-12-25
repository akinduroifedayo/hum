import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Settings › Mail service (#413). Its edges, its foot and its rows are those of
// every settings page: test/settings-pages-1361.test.ts.

const read = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const mail = read("mail-service.css");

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
