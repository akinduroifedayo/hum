// Trusted input only (CDP Input.*). Each worker has its own proxy in front of the production web build and the real API, so replies can be held or lost and their times are known.
import http from "node:http"; import { createRequire } from "node:module"; import { readFile } from "node:fs/promises"; import { appendFileSync, readFileSync, existsSync, writeFileSync } from "node:fs"; import { extname, join, normalize } from "node:path";
import { API, freshSite, held, pair, password, world } from "./api.mjs";
export { freshSite, held, pair, world };
export const { chromium } = createRequire(import.meta.url)("playwright");
export const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
export const until = (t) => sleep(t - Date.now());
export const SIZES = { 320: { width: 320, height: 720 }, 375: { width: 375, height: 760 }, 1440: { width: 1440, height: 900 } };
const DIST = process.env.DIST ?? new URL("../dist", import.meta.url).pathname, STATE = "/srv/ev-state.json";
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png" };
const kindOf = (m, u) => /part-(shortage-fills|reservations)\/preview$/.test(u) ? "preview" : m === "POST" && /part-(shortage-fills|reservations)$/.test(u) ? "confirm" : m === "GET" && /\/weeks\/.*\/conflicts/.test(u) ? "conflicts" : m === "GET" && /part-shortage|part-reservations|\/parts$/.test(u) ? "read" : m === "GET" ? "get" : "write";
/** ctl[kind] = {delay, lose:"before"|"after", fail}. on(kind, fn) runs fn as each reply is written. */
export async function proxy() {
  const ctl = {}, log = [], subs = new Set(), files = new Map(), fresh = { on: true };
  const srv = http.createServer(async (q, s) => {
    if (!q.url.startsWith("/api")) {
      const path = normalize(new URL(q.url, "http://x").pathname), f = path === "/" ? "/index.html" : path;
      const get = async (f) => { if (!files.has(f)) files.set(f, await readFile(join(DIST, f))); s.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream", "cache-control": /assets/.test(f) ? "max-age=9999" : "no-store" }); s.end(files.get(f)); };
      return get(f).catch(() => get("/index.html"));
    }
    // Without this Chrome itself sends a request again when a reused connection drops, which hides what the page did (results/lost-count.jsonl).
    if (fresh.on) s.setHeader("connection", "close");
    const kind = kindOf(q.method, q.url), how = ctl[kind]?.match && !ctl[kind].match.test(q.url) ? undefined : ctl[kind], e = { kind, at: Date.now(), url: q.url, method: q.method }; log.push(e);
    for (const f of subs) f("request", e);
    if (how?.lose === "before") { q.resume(); await sleep(how.delay ?? 0); e.lost = "before"; return s.destroy(); }
    if (how?.fail) { q.resume(); e.status = 500; s.writeHead(500, { "content-type": "application/json" }); return s.end('{"error":"internal"}'); }
    const up = http.request(API + q.url, { method: q.method, headers: q.headers }, (r) => {
      if (!how) { s.writeHead(r.statusCode, fresh.on ? { ...r.headers, connection: "close" } : r.headers); e.status = r.statusCode; e.replied = Date.now(); for (const f of subs) f("reply", e); return r.pipe(s); }
      const b = []; r.on("data", (c) => b.push(c)); r.on("end", async () => {
        e.status = r.statusCode; if (how.delay) await until(e.at + how.delay);
        if (how.lose === "after") { e.lost = "after"; return s.destroy(); }
        e.replied = Date.now(); s.writeHead(r.statusCode, fresh.on ? { ...r.headers, connection: "close" } : r.headers); s.end(Buffer.concat(b)); for (const f of subs) f("reply", e); });
    });
    up.on("error", () => s.destroy()); q.pipe(up);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); srv.keepAliveTimeout = 60000;
  return { fresh, ctl, log, subs, web: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); }, next: (what, kind) => new Promise((r) => { const f = (w, e) => { if (w === what && e.kind === kind) { subs.delete(f); r(e); } }; subs.add(f); }) };
}
/** Read-only watcher in the page: input events, the main button, when a review was painted, replies, focus. Times are epoch ms. */
function watch() {
  const L = (window.__log = []), O = performance.timeOrigin, now = () => O + performance.now();
  const who = (e) => !e ? "none" : e === document.body ? "BODY" : `${e.tagName.toLowerCase()}:${(e.getAttribute?.("aria-label") || e.textContent || "").trim().slice(0, 60)}`;
  for (const type of ["keydown", "keyup", "pointerdown", "pointerup", "click"]) document.addEventListener(type, (e) => L.push({ t: O + e.timeStamp, seen: now(), type, on: who(e.target), trusted: e.isTrusted, detail: e.detail, key: e.key, repeat: e.repeat }), true);
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (/part-shortage|part-reservations|\/parts$|conflicts/.test(e.name)) L.push({ t: O + e.responseEnd, type: "reply", url: e.name.replace(/^.*\/api/, ""), start: O + e.startTime }); }).observe({ type: "resource" });
  let last = "", review = "", active = "", key = null;
  const button = () => {
    const d = document.querySelector("dialog.wo-kit-dialog[open]"), b = d?.querySelector(".at-dialog-foot .hum-btn--primary"); key = b;
    const was = last && JSON.parse(last), s = b ? JSON.stringify({ label: b.textContent, off: b.getAttribute("aria-disabled") === "true", disabled: b.disabled }) : '{"label":"(closed)"}';
    if (s !== last) { last = s; const r = b?.getBoundingClientRect(); L.push({ t: now(), type: "button", ...JSON.parse(s), box: r && [r.x, r.y, r.width, r.height].map((n) => +n.toFixed(1)) });
      const n = JSON.parse(s); if (n.label === was?.label && was?.off && !n.off) window.__on?.(now());
      requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => L.push({ t: now(), type: "button-painted", ...n }); c.port2.postMessage(0); }); }
    const v = d && /After ·/.test(d.innerText) ? d.querySelector(".at-dialog-body div[aria-live]").innerText : "";
    if (v !== review) { review = v; if (v) { const warning = !!d.querySelector(".at-dialog-body strong"), drawn = now(); requestAnimationFrame(() => { let said = false; const say = () => { if (said) return; said = true; L.push({ t: now(), type: "painted", warning, drawn }); window.__painted?.(now()); }; const c = new MessageChannel(); c.port1.onmessage = say; c.port2.postMessage(0); requestAnimationFrame(say); }); } }
  };
  const go = () => { new MutationObserver(button).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-disabled", "disabled", "open"], characterData: true }); };
  if (document.documentElement) go(); else addEventListener("DOMContentLoaded", go);
  const look = () => { const a = who(document.activeElement); if (a !== active) { active = a; L.push({ t: now(), type: "active", active: a }); } requestAnimationFrame(look); }; requestAnimationFrame(look);
}
export async function signedIn(web) {
  if (!existsSync(STATE)) { const b = await chromium.launch(), c = await b.newContext(), p = await c.newPage(); await p.goto(web);
    await p.getByLabel("Email").fill("priya.nair@example.test"); await p.getByLabel("Password", { exact: true }).fill(password); await p.getByRole("button", { name: "Sign in", exact: true }).click(); await p.waitForTimeout(3000); const s = await c.storageState(); writeFileSync(STATE, JSON.stringify(s)); await b.close(); }
  const s = JSON.parse(readFileSync(STATE)); for (const o of s.origins ?? []) o.origin = web; return s;
}
export async function open(size, { touch = false, dark = false, scale = 1, video, browser, headed } = {}) {
  const px = await proxy(), state = await signedIn(px.web), b = browser ?? await chromium.launch(headed ? { headless: false, args: ["--window-position=0,0", "--window-size=520,860"] } : {});
  const context = await b.newContext({ viewport: SIZES[size], deviceScaleFactor: scale, colorScheme: dark ? "dark" : "light", hasTouch: touch, isMobile: touch, storageState: state, ...(video ? { recordVideo: { dir: video, size: SIZES[size] } } : {}) });
  const page = await context.newPage(), paints = new Set(); await page.exposeFunction("__painted", (t) => { for (const f of paints) f(t); }); const ons = new Set(); await page.exposeFunction("__on", (t) => { for (const f of ons) f(t); }); await page.addInitScript(watch);
  const cdp = await context.newCDPSession(page);
  const once = (set) => () => new Promise((r) => { const f = (t) => { set.delete(f); r(t); }; set.add(f); });
  return { nextOn: once(ons), b, px, context, page, cdp, size: Number(size), touch, ctl: px.ctl, nextPaint: () => new Promise((r) => { const f = (t) => { paints.delete(f); r(t); }; paints.add(f); }), cpu: (rate) => cdp.send("Emulation.setCPUThrottlingRate", { rate }), done: async () => { await context.close(); if (!browser) await b.close(); px.close(); } };
}
export const main = (page) => page.locator("dialog.wo-kit-dialog[open] .at-dialog-foot .hum-btn--primary");
export const label = (page) => main(page).textContent({ timeout: 300 }).catch(() => "(closed)");
export const text = async (page) => (await page.locator("dialog.wo-kit-dialog[open] .at-dialog-body").innerText({ timeout: 300 }).catch(() => null))?.replace(/\n+/g, " / ") ?? null;
export const ready = (page, l) => page.waitForFunction((l) => { const x = document.querySelector("dialog.wo-kit-dialog[open] .at-dialog-foot .hum-btn--primary"); return x?.textContent === l && !x.hasAttribute("aria-disabled") && !x.disabled; }, l, { timeout: 9000, polling: 15 });
export const REVIEW = { fill: "Review change", move: "Review move" }, ACTION = { fill: "Fill shortage", move: "Move reservation" };
export const middle = async (page) => { const b = await main(page).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const quiet = (p) => p.catch(() => {});
/** One press. at: when it goes down. hold: ms down. Mouse click counts follow what Chrome gives a real mouse: next of a double click within 500 ms and under 3 px, 1-2-3 then 1 again. */
export function presser(h) {
  let prev = null; const c = h.cdp;
  return async (input, at, hold, xy) => {
    if (input === "enter" || input === "space") { const k = input === "enter" ? { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" } : { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " };
      await until(at); quiet(c.send("Input.dispatchKeyEvent", { type: "keyDown", ...k })); await until(at + hold); quiet(c.send("Input.dispatchKeyEvent", { type: "keyUp", ...k, text: undefined })); return; }
    const [x, y] = xy;
    if (input === "tap") { await until(at); quiet(c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })); await until(at + hold); quiet(c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })); return; }
    const near = prev && at - prev.at <= 500 && Math.hypot(x - prev.x, y - prev.y) < 3; const n = near ? (prev.n % 3) + 1 : 1; prev = { at, x, y, n };
    quiet(c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y })); await until(at);
    quiet(c.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: n })); await until(at + hold); quiet(c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: n }));
  };
}
/** A held key repeats, as a keyboard does: 250 ms, then every 33 ms. */
export async function heldKey(h, input, from, to) { const k = input === "enter" ? { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" } : { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " };
  await until(from); quiet(h.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...k })); for (let t = from + 250; t < to; t += 33) { await until(t); quiet(h.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", autoRepeat: true, ...k })); } await until(to); quiet(h.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...k, text: undefined })); }
/** Opens the job and the sheet, picks the other job, and stops with focus on the review button. */
export async function toReview(h, w, p, flow) {
  const { page } = h; for (const k of Object.keys(h.ctl)) delete h.ctl[k];
  const press = (l) => (h.touch ? l.tap() : l.click());
  // The same jobs, unchanged: leave the sheet as a person would and open it again. Otherwise load the page.
  const again = h.last === p && await main(page).count() && await (async () => { await press(page.locator("dialog.wo-kit-dialog[open] .at-dialog-foot .hum-btn--secondary")); const q = page.getByRole("button", { name: /^(Discard|Leave)/ }); await q.or(page.locator("body:not(:has(dialog[open]))")).first().waitFor({ timeout: 2000 }); if (await q.count()) await press(q); await page.locator("dialog[open]").waitFor({ state: "detached", timeout: 2000 }); return true; })().catch(() => false);
  h.last = p; h.reopened = again;
  if (!again) await page.goto(`${h.px.web}/?work-order=${flow === "fill" ? p.pump : p.standby}&site=${w.site}`);
  if (flow === "fill") { const o = page.getByRole("button", { name: /^Fill shortage/ }).last(); await o.waitFor(); await page.waitForTimeout(again ? 30 : 200); await press(o); }
  else { const m = page.locator(".nq-part-actions .nq-icon-button"); await m.waitFor(); await page.waitForTimeout(again ? 30 : 200); await press(m); await press(page.getByRole("menuitem", { name: /^Move reservation/ })); }
  await main(page).waitFor(); await page.waitForTimeout(40);
  await page.keyboard.press("Tab"); await page.keyboard.press("ArrowDown");
  const want = page.getByRole("option", { name: new RegExp(p.u + "( |$|\\b)") }).last(); await want.waitFor(); await page.keyboard.press("End");
  for (let i = 0; i < 120 && !(await want.evaluate((e) => e === document.activeElement || e.hasAttribute("data-focused"))); i++) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter"); await page.getByRole("option").first().waitFor({ state: "detached" });
  for (let i = 0; i < 5 && !(await main(page).evaluate((e) => e === document.activeElement)); i++) { await page.waitForTimeout(20); await page.keyboard.press("Tab"); }
  const on = await page.evaluate(() => document.activeElement.textContent); if (on !== REVIEW[flow]) throw new Error("focus is on " + on);
}
export async function toMain(page) { for (let i = 0; i < 14; i++) { if (await main(page).evaluate((e) => e === document.activeElement)) return i; await page.keyboard.press("Tab"); } throw new Error("Tab never reached the main button"); }
export const focus = (page) => page.evaluate(() => { const e = document.activeElement; if (e === document.body) return { on: "BODY" }; const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.x + Math.min(r.width / 2, 40), r.y + r.height / 2), s = getComputedStyle(e); return { on: `${e.tagName.toLowerCase()}:${(e.getAttribute("aria-label") ?? e.textContent).trim().slice(0, 70)}`, on_screen: r.top >= 0 && r.bottom <= innerHeight && r.width > 0, uncovered: !!at && (e.contains(at) || at.contains(e)), outline: `${s.outlineStyle} ${s.outlineWidth}` }; });
export const start = async (h) => { h.px.log.length = 0; await h.page.evaluate(() => { window.__log.length = 0; }); };
/** What happened since start(): presses placed against the reply, the paint and the button coming on; commits; stock and both jobs. */
export async function finish(h, w, p, before, extra) {
  const L = await h.page.evaluate(() => window.__log), after = await held(w, p), commits = h.px.log.filter((e) => e.kind === "confirm");
  const on = (e) => e.type === "keydown" ? (e.key === "Enter" || e.key === " ") && !e.repeat : e.type === "pointerdown", downs = L.filter(on), t0 = downs[0]?.t ?? 0, rel = (t) => Math.round(t - t0);
  // Each review: its reply, its paint, and when confirm came on.
  const act = Object.values(ACTION), B = L.filter((e) => e.type === "button"), reviews = L.filter((e) => e.type === "painted").map((e) => { const reply = L.filter((r) => r.type === "reply" && r.t <= e.drawn && /preview$/.test(r.url)).at(-1)?.t, off = B.filter((b) => b.t <= e.t && act.includes(b.label)).at(-1), avail = B.find((b) => b.t > e.t && act.includes(b.label) && !b.off && !b.disabled); const next = L.find((x) => x.type === "painted" && x.t > e.t); const ok = avail && (!next || avail.t < next.t); return { reply, painted: e.t, warning: e.warning, off: off?.off ?? null, off_box: off?.box, on: ok ? avail.t : null, on_box: ok ? avail.box : null }; });
  const place = (t) => { for (const r of [...reviews].reverse()) { if (r.on && t >= r.on) return ["on", t - r.on]; if (t >= r.painted) return ["hold", t - r.painted]; if (r.reply && t >= r.reply) return ["gap", t - r.reply]; if (r.reply && t >= r.reply - 150) return ["before-reply", t - r.reply]; } return ["pending", null]; };
  // For a press on Refresh or Check outcome: the reply that settled it, and when what came of it was painted.
  const busy = B.findIndex((b) => b.off), done = busy >= 0 ? B.slice(busy + 1).find((b) => !b.off || b.label !== B[busy].label) : null; const settled = done && { reply: L.filter((r) => r.type === "reply" && r.t <= done.t).at(-1)?.t, painted: L.find((x) => x.type === "button-painted" && x.t >= done.t)?.t };
  if (extra.start && settled?.reply && settled.painted) for (const e of downs.slice(1)) e.around = e.t < settled.reply - 4 ? "before" : e.t <= settled.reply + 4 ? "same" : e.t < settled.painted ? "gap" : "after";
  const presses = downs.map((e) => { const [where, ms] = place(e.t); return { at: rel(e.t), where, ms: ms === null ? null : Math.round(ms), on: e.on, ...(e.around ? { around: e.around } : {}) }; });
  const by = commits.map((c) => { const d = downs.filter((e) => e.t <= c.at + 1).at(-1); return d ? { ...presses[downs.indexOf(d)], n: downs.indexOf(d) + 1, sent: rel(c.at) } : { where: "none", sent: rel(c.at) }; });
  const row = { v: 2, flow: extra.flow, size: h.size, reopened: h.reopened, ...extra, presses, clicks: L.filter((e) => e.type === "click").map((e) => ({ at: rel(e.t), detail: e.detail, on: e.on })), trusted: downs.length > 0 && downs.every((e) => e.trusted),
    reviews: reviews.map((r) => ({ reply: r.reply ? rel(r.reply) : null, painted: rel(r.painted), warning: r.warning, off_at_paint: r.off, hold_ms: r.on ? +(r.on - r.painted).toFixed(1) : null, moved: r.on ? JSON.stringify(r.off_box) !== JSON.stringify(r.on_box) : null })),
    commits: commits.length, commit_status: commits.map((c) => c.status ?? c.lost), by, before, after, changed: JSON.stringify(before) !== JSON.stringify(after), body: L.some((e) => e.type === "active" && e.active === "BODY"), ended: await label(h.page), focus: (await focus(h.page)).on, labels: B.map((b) => `${rel(b.t)} ${b.label}${b.off ? " (off)" : ""}`), outcome_asks: h.px.log.filter((e) => e.kind === "preview" || e.kind === "read").length };
  return row;
}
export const save = (file, row) => appendFileSync(new URL(`../results/${file}.jsonl`, import.meta.url), JSON.stringify(row) + "\n");
