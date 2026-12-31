// Drives Move reservation and Fill shortage with trusted browser input. Nothing is dispatched from page script.
import { createRequire } from "node:module"; import { existsSync } from "node:fs";
import { WEB, HEAD, held, password } from "./api.mjs";
export const { chromium } = createRequire(import.meta.url)("playwright");
export const SIZES = { 320: { width: 320, height: 720 }, 1440: { width: 1440, height: 900 } };
export const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
export const STATE = `/srv/state-${HEAD}.json`;
/** In the page, read-only: input, focus, the main button, and when a review reached the screen. */
function watch() {
  const L = (window.__log = []), now = () => performance.timeOrigin + performance.now();
  const who = (e) => !e ? "none" : e === document.body ? "BODY" : `${e.tagName.toLowerCase()}:${(e.getAttribute?.("aria-label") || (e.tagName === "SELECT" ? "other job" : e.textContent) || "").trim().slice(0, 60)}`;
  for (const type of ["keydown", "keyup", "pointerdown", "mousedown", "click", "submit"])
    document.addEventListener(type, (e) => L.push({ t: performance.timeOrigin + e.timeStamp, type, on: who(e.target), trusted: e.isTrusted, detail: e.detail, ptr: e.pointerType, key: e.key, repeat: e.repeat }), true);
  let last = "", review = "", active = "";
  const look = () => {
    const d = document.querySelector("dialog.wo-kit-dialog[open]"), b = d?.querySelector(".at-dialog-foot .hum-btn--primary"), r = b?.getBoundingClientRect();
    const s = b ? JSON.stringify({ label: b.textContent, unavailable: b.getAttribute("aria-disabled") === "true", disabled: b.disabled, box: [r.x, r.y, r.width, r.height].map(Math.round) }) : '{"label":"(closed)"}';
    if (s !== last) { last = s; L.push({ t: now(), type: "button", ...JSON.parse(s) }); }
    const v = d && /After ·/.test(d.innerText) ? d.querySelector(".at-dialog-body").innerText : "";
    if (v !== review) { review = v; if (v) { const warning = !!d.querySelector(".at-dialog-body strong"), c = new MessageChannel(); c.port1.onmessage = () => L.push({ t: now(), type: "review-painted", warning }); c.port2.postMessage(0); } }
    const a = who(document.activeElement);
    if (a !== active) { active = a; L.push({ t: now(), type: "active", active: a }); }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
export async function openPage(browser, size, opts = {}) {
  const base = { viewport: SIZES[size], deviceScaleFactor: opts.scale ?? 1, colorScheme: opts.dark ? "dark" : "light", hasTouch: !!opts.touch, isMobile: !!opts.mobile };
  if (!existsSync(STATE)) throw new Error("run signin.mjs first");
  const context = await browser.newContext({ ...base, storageState: STATE, ...(opts.video ? { recordVideo: { dir: opts.video, size: SIZES[size] } } : {}) });
  const page = opts.page ?? await context.newPage(); await page.addInitScript(watch);
  const ctl = {}, net = [];
  const kind = (r) => r.method() !== "POST" ? null : /part-(shortage-fills|reservations)\/preview$/.test(r.url()) ? "preview" : /part-(shortage-fills|reservations)$/.test(r.url()) ? "confirm" : null;
  page.on("request", (r) => { const k = kind(r); if (k) net.push({ kind: k, sent: Date.now(), r }); });
  const end = (status) => async (r) => { const n = net.find((x) => x.r === r); if (n) { n.ms = Date.now() - n.sent; n.status = status ?? (await r.response())?.status(); } };
  page.on("requestfinished", end()); page.on("requestfailed", end("lost"));
  if (opts.route) await page.route(/part-shortage-fills|part-reservations|\/parts\b|part-shortage-sources/, async (route) => {
    const how = ctl[kind(route.request()) ?? "read"];
    if (!how) return route.continue();
    if (how.delay) await sleep(how.delay);
    if (how.lose === "before") return route.abort("connectionreset");
    if (how.lose === "after") { await route.fetch(); return route.abort("connectionreset"); }
    if (how.fail) return route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"internal"}' });
    return route.continue();
  });
  return { context, page, ctl, net, size, opts };
}
export const main = (page) => page.locator("dialog.wo-kit-dialog[open] .at-dialog-foot .hum-btn--primary");
export const sheet = (page) => page.locator("dialog.wo-kit-dialog[open] .at-dialog-body").innerText({ timeout: 300 }).catch(() => null);
export const label = (page) => main(page).textContent({ timeout: 300 }).catch(() => "(closed)");
export const until = (page, l) => page.waitForFunction((l) => { const x = document.querySelector("dialog.wo-kit-dialog[open] .at-dialog-foot .hum-btn--primary"); return x?.textContent === l && !x.hasAttribute("aria-disabled"); }, l, { timeout: 8000, polling: 20 });
export const REVIEW = { fill: "Review change", move: "Review move" };
export const ACTION = { fill: "Fill shortage", move: "Move reservation" };
/** Opens the job and its sheet, picks the other job with the keyboard, and stops with focus on Review change. */
export async function toReview(h, w, p, flow) {
  const { page } = h; h.net.length = 0; for (const k of Object.keys(h.ctl)) delete h.ctl[k];
  await page.goto(`${WEB}/?work-order=${flow === "fill" ? p.pump : p.standby}&site=${w.site}`);
  const opener = page.getByRole("button", { name: flow === "fill" ? /^Fill shortage/ : /^Actions for|actions/i }).last();
  const press = (l) => (h.opts.touch ? l.tap() : l.click());
  if (flow === "fill") { await opener.waitFor(); await page.waitForTimeout(350); await press(opener); }
  else { const m = page.locator(".nq-part-actions .nq-icon-button"); await m.waitFor(); await page.waitForTimeout(350); await press(m); await press(page.getByRole("menuitem", { name: /^Move reservation/ })); }
  await main(page).waitFor(); await page.waitForTimeout(60);
  await page.keyboard.press("Tab"); await page.keyboard.press("ArrowDown");
  // Move lists every open job at this site; type the one this run made.
  const want = page.getByRole("option", { name: new RegExp(p.u + "( |$|\\b)") }).last(); await want.waitFor();
  if (flow === "fill") await page.keyboard.press("End"); else await page.keyboard.press("End");
  for (let i = 0; i < 80 && !(await want.evaluate((e) => e === document.activeElement || e.hasAttribute("data-focused") || e.getAttribute("aria-selected") === "true" && false)); i++) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter"); await page.getByRole("option").first().waitFor({ state: "detached" });
  await page.waitForTimeout(60);
  for (let i = 0; i < 4 && (await page.evaluate(() => document.activeElement.textContent)) !== REVIEW[flow]; i++) await page.keyboard.press("Tab");
  const on = await page.evaluate(() => document.activeElement.textContent);
  if (on !== REVIEW[flow]) throw new Error("focus is on " + on);
}
/** Tab, as a person would, until focus is on the main button. */
export async function toMain(page) { for (let i = 0; i < 14; i++) { if (await main(page).evaluate((e) => e === document.activeElement)) return i; await page.keyboard.press("Tab"); } throw new Error("Tab never reached the main button"); }
const middle = async (page) => { const b = await main(page).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
/** Separate presses, `gap` ms from one press to the next. `kind`: a list of keys, mouse, slip (a mouse that moves 4 px between presses), tap (moves 2 px), tapslip (moves 26 px), hold-enter, hold-space. */
export async function presses(h, kind, gap, count, hold = 30) {
  if (kind.startsWith("hold-")) { const k = kind === "hold-enter" ? "Enter" : "Space"; for (let i = 0; i < 36; i++) { await h.page.keyboard.down(k); await sleep(i ? 33 : 250); } return h.page.keyboard.up(k); }
  const { page } = h, keys = { enter: ["Enter"], space: ["Space"], "enter-space": ["Enter", "Space"] }[kind];
  if (keys) { const t0 = Date.now(); for (let i = 0; i < count; i++) { const k = keys[i % keys.length]; await sleep(t0 + i * gap - Date.now()); await page.keyboard.down(k); await sleep(t0 + i * gap + hold - Date.now()); await page.keyboard.up(k); } return; }
  const [x, y] = await middle(page);
  if (kind.startsWith("tap")) { const step = kind === "tap" ? 2 : 26; h.cdp ??= await h.context.newCDPSession(page); const t0 = Date.now();
    for (let i = 0; i < count; i++) { await sleep(t0 + i * gap - Date.now()); await h.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + (i % 2) * step, y }] }); await sleep(t0 + i * gap + hold - Date.now()); await h.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); } return; }
  await page.mouse.move(x, y); const t0 = Date.now();
  for (let i = 0; i < count; i++) {
    // Chrome counts a press as the next of a double click within 500 ms and about 4 px; Playwright leaves the count to the caller.
    // Measured in results/click-counts.json: 3 px or more starts again at 1, and so does a fourth press.
    const n = kind === "slip" || gap > 500 ? 1 : (i % 3) + 1;
    if (kind === "slip" && i) await page.mouse.move(x + 4 * (i % 2), y);
    await sleep(t0 + i * gap - Date.now()); await page.mouse.down({ clickCount: n }); await sleep(t0 + i * gap + hold - Date.now()); await page.mouse.up({ clickCount: n });
  }
}
export const log = (page) => page.evaluate(() => window.__log);
export const clearLog = (page) => page.evaluate(() => { window.__log.length = 0; });
export const focus = (page) => page.evaluate(() => { const e = document.activeElement; if (e === document.body) return { on: "BODY" }; const s = getComputedStyle(e), r = e.getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { on: `${e.tagName.toLowerCase()}:${(e.getAttribute("aria-label") ?? e.textContent).trim().slice(0, 70)}`, on_screen: r.top >= 0 && r.bottom <= innerHeight && r.width > 0, uncovered: !!at && (e.contains(at) || at.contains(e)), focus_visible: e.matches(":focus-visible"), outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`, shadow: s.boxShadow.slice(0, 50), box: [r.x, r.y, r.width, r.height].map(Math.round) }; });
export async function record(h, w, p, flow, before, extra) {
  const L = await log(h.page), after = await held(w, p), key = !["mouse", "slip", "tap", "tapslip"].includes(extra.input) && !extra.pointer;
  const down = L.filter((e) => key ? e.type === "keydown" && (e.key === "Enter" || e.key === " ") : e.type === "pointerdown");
  const t0 = down[0]?.t, rel = (t) => (t === undefined ? null : Math.round(t - t0));
  const painted = L.filter((e) => e.type === "review-painted"), confirms = h.net.filter((n) => n.kind === "confirm"), previews = h.net.filter((n) => n.kind === "preview");
  const seen = confirms[0] && painted.filter((e) => e.t <= confirms[0].sent + 2).at(-1), press = confirms[0] && down.filter((e) => e.t <= confirms[0].sent + 2).at(-1);
  return { head: HEAD, flow, size: h.size, ...extra, presses: down.map((e) => rel(e.t)), on: down.map((e) => e.on), trusted: down.length > 0 && down.every((e) => e.trusted), clicks: L.filter((e) => e.type === "click").map((e) => ({ at: rel(e.t), detail: e.detail, on: e.on })),
    preview_ms: previews.map((n) => n.ms), painted: painted.map((e) => rel(e.t)), warning: painted.at(-1)?.warning ?? null, confirms: confirms.length, confirm_status: confirms.map((n) => n.status),
    paint_to_confirming_press_ms: press ? (seen ? Math.round(press.t - seen.t) : "before paint") : null, before, after, moved: after.pump > before.pump, ended: await label(h.page), focus: await focus(h.page),
    body: L.some((e) => e.type === "active" && e.active === "BODY"), focus_path: L.filter((e) => e.type === "active").map((e) => `${rel(e.t)} ${e.active}`), labels: L.filter((e) => e.type === "button").map((e) => e.label + (e.unavailable ? " (unavailable)" : "")), boxes: [...new Set(L.filter((e) => e.box).map((e) => `${e.label}@${e.box}`))] };
}
export { held };
