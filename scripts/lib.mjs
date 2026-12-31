import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire("./node_modules/");
export const { chromium } = require("playwright");
export const OUT = process.env.OUT ?? "./out";
export const BASE = process.env.BASE ?? "http://127.0.0.1:5867";
export const seed = JSON.parse(readFileSync(process.env.SEED ?? `./out/seed.json`, "utf8"));
const CHECKOUT = process.env.CHECKOUT ?? "./head-checkout";
const password = readFileSync(`${CHECKOUT}/scripts/dev-fixture.mjs`, "utf8").match(/const password = "(.+)"/)[1];
const STATE = process.env.STATE ?? "./private/hum-state.json"; // cookies: never pushed
export async function signIn(b) {
  const c = await b.newContext(); const p = await c.newPage(); await p.goto(BASE);
  await p.getByLabel("Email").fill("priya.nair@example.test"); await p.getByLabel("Password", { exact: true }).fill(password);
  await p.getByRole("button", { name: "Sign in" }).click(); await p.getByRole("button", { name: /Dallas Plant 02/ }).click(); await p.locator("nav").first().waitFor(); await p.waitForTimeout(1500);
  await c.storageState({ path: STATE, indexedDB: true }); await c.close();
}
export const logs = [];
export async function open(b, o = {}) {
  const { w = 1440, h = 1000, theme = "light", ...rest } = o;
  const c = await b.newContext({ viewport: { width: w, height: h }, colorScheme: theme, storageState: STATE, ...rest });
  const p = await c.newPage(); p.tag = `${w}-${theme}`;
  p.on("console", (m) => { if (["error", "warning"].includes(m.type())) logs.push([p.tag, m.type(), m.text().slice(0, 300)]); });
  p.on("pageerror", (e) => logs.push([p.tag, "pageerror", String(e).slice(0, 300)]));
  p.on("response", (r) => { if (r.status() >= 400) logs.push([p.tag, r.status(), r.url().replace(BASE, "")]); });
  p.on("requestfailed", (r) => logs.push([p.tag, "failed", r.failure()?.errorText, r.url().replace(BASE, "").slice(0, 120)]));
  return p;
}
export const { sites: S, asset: A, loc: L, people: P } = seed;
export const link = (q = {}, site = S.D02) => `${BASE}/?${new URLSearchParams({ page: "work-report", site, ...q })}`;
export const go = async (p, q, site) => { await p.goto(link(q, site)); await ready(p); };
export const ready = async (p) => { await p.locator(".wkr-headline, .wkr-later, .pm-empty").first().waitFor({ timeout: 20000 }); await p.waitForTimeout(500); };
export const shot = (p, n, o) => p.screenshot({ path: `${OUT}/${n}.png`, ...o });
export const overflow = (p) => p.evaluate(() => { const vw = document.documentElement.clientWidth; const o = [document.documentElement.scrollWidth - vw];
  const bad = []; for (const e of document.querySelectorAll("main *")) { const r = e.getBoundingClientRect(); if (r.width && r.right > vw + 1 && !e.closest(".wkr-table-room")) bad.push([e.tagName, e.className?.toString().slice(0, 40), Math.round(r.right)]); }
  const m = document.querySelector("main"); return { page: o[0], main: m ? m.scrollWidth - m.clientWidth : null, bad: bad.slice(0, 6) }; });
export const text = (p, s) => p.locator(s).allInnerTexts().then((a) => a.map((x) => x.replace(/\s+/g, " ").trim()));
