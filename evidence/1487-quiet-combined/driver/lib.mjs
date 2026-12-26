import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = import.meta.dirname;
// Written by serve.mjs for this run, outside the evidence.
export const { ids, running, LONG, PASSWORD, old, before } = JSON.parse(readFileSync(process.env.SERVERS, "utf8"));
const shots = join(here, "screenshots");
mkdirSync(shots, { recursive: true });

export const results = [];
/** `level`: REAL (restored Hum) or MOCKED (one address answered by the test). */
export function check(level, id, what, observed, expected) {
  let pass = true;
  try {
    assert.deepEqual(observed, expected);
  } catch {
    pass = false;
  }
  results.push({ level, check: id, what, pass, observed, expected });
  console.log(`${pass ? "PASS" : "FAIL"} ${level} ${id} ${what}: ${JSON.stringify(observed)}`);
  if (!pass) console.log(`     expected ${JSON.stringify(expected)}`);
}
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function until(what, yes, ms = 14_000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(40)) if (await yes()) return;
  throw new Error(`waited too long for ${what}`);
}
export const browser = await chromium.launch();

export async function open(copy, who = "ada", { size = [1280, 900], scale = 1, site = "Tinmill", route } = {}) {
  const { url } = running[copy];
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, permissions: ["clipboard-read", "clipboard-write"] });
  const sent = [];
  const all = [];
  const errors = [];
  ctx.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (/off-since-restore|full-exports\/restored/.test(pathname)) sent.push(`${r.method()} ${pathname}`);
    all.push(`${r.method()} ${pathname}`);
  });
  if (route) await route(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url);
  await page.getByLabel("Email").fill(`${who}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const shell = page.getByRole("navigation").first();
  const choose = page.getByText("Choose a site", { exact: true }).first();
  await shell.or(choose).first().waitFor();
  if (await choose.isVisible()) {
    await page.getByText(site, { exact: true }).first().click();
    await shell.waitFor();
  }
  const h1 = page.getByRole("heading", { level: 1 });
  const one = {
    ctx, page, sent, all, errors, h1, url,
    off: () => sent.filter((s) => s.includes("off-since")).length,
    overview: () => sent.filter((s) => s.includes("GET /api/full-exports/restored")).length,
    // By the settings menu, as a person goes.
    go: async (to) => {
      const name = { people: "People & roles", "mail-service": "Mail service", ai: "AI settings" }[to];
      await page.goto(url);
      await page.getByRole("button", { name: "Manage" }).first().click();
      await page.locator(".settings-item", { hasText: name }).first().click();
      if (to === "people") await page.locator(".person-row").first().waitFor();
      else await h1.filter({ hasText: name }).waitFor();
    },
    list: async () => { await page.goto(`${url}/?page=full-export`); await h1.filter({ hasText: "is back" }).waitFor(); },
    lines: () => page.locator("main .is-restored .fx-who > p:first-child").allInnerTexts(),
    badge: async () => (await page.locator(".settings-item", { hasText: "Full export" }).allInnerTexts()).map((t) => t.replace(/\s+/g, " ")),
    press: (name, exact = false) => page.getByRole("button", { name, exact }).click(),
    text: async () => (await page.locator("body").innerText()).replace(/\s+/g, " "),
    main: async () => (await page.locator("main").innerText()).replace(/\s+/g, " "),
    rows: () => page.locator(".person-row").evaluateAll((all) => all.map((r) => r.title)),
    current: () => page.locator('.person-row[aria-current="true"]').evaluateAll((all) => all.map((r) => r.title)),
    focus: () => page.evaluate(() => { const a = document.activeElement; return `${a?.tagName} ${a?.getAttribute("aria-label") ?? (a?.title || a?.name || a?.textContent?.trim())}`; }),
    wide: () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    shot: (name) => page.screenshot({ path: join(shots, `${name}.png`) }),
  };
  return one;
}
