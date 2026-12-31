import { chromium, open, go, ready, shot, text, link, BASE, S } from "./lib.mjs";
const b = await chromium.launch(); const say = (...a) => console.log(...a.map((x) => typeof x === "string" ? x : JSON.stringify(x)));
const look = (p) => p.evaluate(() => { const e = document.activeElement; return [e?.tagName, e?.closest("li")?.dataset.record?.slice(0, 8) ?? null, Math.round(document.querySelector("main")?.scrollTop ?? 0), Math.round(e?.getBoundingClientRect().top), document.querySelectorAll(".wkr-list>li").length]; });
const run = async (tag, w, enter, n, more, via) => { const p = await open(b, { w, h: 800 }); 
  if (enter === "app") { await p.goto(BASE); await p.locator("nav").first().waitFor(); await p.getByRole("button", { name: "Reports" }).first().click(); await p.getByRole("button", { name: "Work that came in and went out" }).click(); await ready(p); } else await go(p);
  if (w < 1200) { await p.locator(".wkr-sum button").first().click(); await p.waitForTimeout(500); }
  if (more) { await p.locator(".wkr-more.is-jobs").click(); await p.waitForTimeout(300); }
  const row = p.locator(".wkr-list > li button").nth(n); await row.scrollIntoViewIfNeeded(); await row.focus(); await p.waitForTimeout(100); const was = await look(p); if (via === "key") await p.keyboard.press("Enter"); else await row.click(); await p.waitForTimeout(1500);
  if (tag === "app-top") { await shot(p, "job-open"); say("back controls", (await text(p, "header button, main button")).slice(0, 12)); }
  if (via === "inapp") await p.locator("button, a").filter({ hasText: /^\s*Work\s*$/ }).first().click(); else await p.goBack();
  const t = []; for (const ms of [300, 700, 1500]) { await p.waitForTimeout(ms); t.push(await look(p)); } say(tag, w, "was", was, "after", t); await shot(p, `return-${tag}-${w}`); await p.context().close(); };
await Promise.all([run("app-top", 1440, "app", 2, false), run("app-more", 1440, "app", 25, true), run("link-more", 1440, "link", 25, true), run("app-inapp", 1440, "app", 2, false, "inapp").catch((e) => say("inapp", String(e).slice(0, 200)))]);
await Promise.all([run("drawer-app", 1024, "app", 6, false), run("drawer-key", 390, "app", 5, false, "key"), run("app-key", 1440, "app", 5, false, "key")]); await b.close();
