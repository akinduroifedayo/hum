// Drives Fill shortage with trusted CDP input (Playwright keyboard and mouse). Nothing is dispatched from page script.
import { createRequire } from "node:module";
import { WEB, held } from "./api.mjs";
export const { chromium } = createRequire(import.meta.url)("playwright");
export const STATE = process.env.STATE ?? new URL("../../state.json", import.meta.url).pathname;
export const SIZES = { 320: { width: 320, height: 720 }, 1440: { width: 1440, height: 900 } };
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

/** In the page: read-only. Logs input, focus, the main button and when a review reached the screen. */
function watch() {
  const L = (window.__log = []);
  const now = () => performance.timeOrigin + performance.now();
  const who = (e) => !e ? "none" : e === document.body ? "BODY" : `${e.tagName.toLowerCase()}:${(e.getAttribute("aria-label") || (e.tagName === "SELECT" ? "source job" : e.textContent) || "").trim().slice(0, 40)}`;
  for (const type of ["keydown", "keyup", "mousedown", "click", "submit", "focusin", "focusout"])
    document.addEventListener(type, (e) => L.push({ t: now(), type, on: who(e.target), trusted: e.isTrusted, ...(type === "keydown" ? { key: e.key, repeat: e.repeat } : {}), active: who(document.activeElement) }), true);
  let last = "", review = "", active = "";
  const look = () => {
    const d = document.querySelector("dialog.wo-kit-dialog[open]"), b = d?.querySelector("button[type=submit]");
    const r = b?.getBoundingClientRect();
    const s = b ? JSON.stringify({ label: b.textContent, unavailable: b.getAttribute("aria-disabled") === "true", disabled: b.disabled, box: [r.x, r.y, r.width, r.height].map(Math.round) }) : "closed";
    if (s !== last) { last = s; L.push({ t: now(), type: "button", ...(b ? JSON.parse(s) : { label: "(closed)" }) }); }
    const v = d ? [...d.querySelectorAll(".wo-fill-side, .at-dialog-body strong")].map((x) => x.textContent).join("|") : "";
    if (v !== review) { review = v; if (v) { const warning = !!d.querySelector(".at-dialog-body strong"); const c = new MessageChannel(); c.port1.onmessage = () => L.push({ t: now(), type: "review-painted", warning }); c.port2.postMessage(0); } }
    const a = who(document.activeElement);
    if (a !== active) { active = a; L.push({ t: now(), type: "active", active: a }); }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

/** `ctl.preview` / `ctl.fill` / `ctl.reads` say what happens to those requests. */
export async function openPage(browser, size, opts = {}) {
  const context = await browser.newContext({ viewport: SIZES[size], storageState: STATE, deviceScaleFactor: opts.scale ?? 1, colorScheme: opts.dark ? "dark" : "light", ...(opts.video ? { recordVideo: { dir: opts.video, size: SIZES[size] } } : {}) });
  const page = await context.newPage();
  await page.addInitScript(watch);
  const ctl = {}, net = [];
  const kind = (r) => /part-shortage-fills\/preview$/.test(r.url()) ? "preview" : /part-shortage-fills$/.test(r.url()) && r.method() === "POST" ? "confirm" : null;
  page.on("request", (r) => { const k = kind(r); if (k) net.push({ kind: k, sent: Date.now(), r }); });
  const end = (status) => async (r) => { const n = net.find((x) => x.r === r); if (n) { n.done = Date.now(); n.ms = n.done - n.sent; n.status = status ?? (await r.response())?.status(); } };
  page.on("requestfinished", end()); page.on("requestfailed", end("lost"));
  if (opts.route) await page.route(/part-shortage-fills|part-reservations|\/parts\b|part-shortage-sources/, async (route) => {
    const r = route.request(), k = kind(r) ?? "read";
    const how = ctl[k];
    if (!how) return route.continue();
    if (how.delay) await sleep(how.delay);
    if (how.lose === "before") return route.abort("connectionreset");
    if (how.lose === "after") { await route.fetch(); return route.abort("connectionreset"); }
    if (how.fail) return route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"internal"}' });
    return route.continue();
  });
  return { context, page, ctl, net, size };
}
export const main = (page) => page.locator("dialog.wo-kit-dialog button[type=submit]");
export const label = (page) => main(page).textContent({ timeout: 300 }).catch(() => "(closed)");
/** Tab to the source picker, open it, and take its last option (its only job). */
export async function pick(page) {
  await page.keyboard.press("Tab"); await page.keyboard.press("ArrowDown");
  await page.getByRole("option").last().waitFor();
  await page.keyboard.press("End"); await page.keyboard.press("Enter");
  await page.getByRole("option").first().waitFor({ state: "detached" });
  await page.waitForTimeout(80);
}
/** Opens the job and the sheet, picks the source job by keyboard and stops with focus on Review change. */
export async function toReview(h, w, p) {
  const { page } = h;
  h.net.length = 0; for (const k of Object.keys(h.ctl)) delete h.ctl[k];
  await page.goto(`${WEB}/?work-order=${p.pump}&site=${w.site}`);
  const opener = page.getByRole("button", { name: /^Fill shortage/ });
  await opener.waitFor(); await page.waitForTimeout(500);
  await opener.click(); await main(page).waitFor();
  await pick(page);
  await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
  await page.waitForTimeout(80);
  const on = await page.evaluate(() => document.activeElement.textContent);
  if (on !== "Review change") throw new Error("focus is on " + on);
}
/** `count` separate presses, `gap` ms from one key-down to the next. */
export async function enters(page, gap, count = 2, hold = 30) {
  const t0 = Date.now();
  for (let i = 0; i < count; i++) {
    await sleep(t0 + i * gap - Date.now());
    await page.keyboard.down("Enter"); await sleep(t0 + i * gap + hold - Date.now()); await page.keyboard.up("Enter");
  }
}
export async function clicks(page, gap, count = 2, hold = 30) {
  const b = await main(page).boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  const t0 = Date.now();
  for (let i = 0; i < count; i++) {
    await sleep(t0 + i * gap - Date.now());
    await page.mouse.down({ clickCount: i + 1 }); await sleep(t0 + i * gap + hold - Date.now()); await page.mouse.up({ clickCount: i + 1 });
  }
}
export const log = (page) => page.evaluate(() => window.__log);
export const clearLog = (page) => page.evaluate(() => { window.__log.length = 0; });
/** What one quick-press run did, from the page's own clock (same machine as the request clock). */
export async function record(h, w, p, before, extra) {
  const L = await log(h.page), after = await held(w, p);
  const presses = L.filter((e) => (extra.input !== "key" ? e.type === "mousedown" : e.type === "keydown" && e.key === "Enter"));
  const t0 = presses[0].t, rel = (t) => (t === undefined ? null : Math.round(t - t0));
  const painted = L.filter((e) => e.type === "review-painted");
  const previews = h.net.filter((n) => n.kind === "preview"), confirms = h.net.filter((n) => n.kind === "confirm");
  const seen = painted.filter((e) => confirms[0] && e.t <= confirms[0].sent + 1).at(-1);
  // The press that confirmed: the last one before the confirm request left.
  const press = confirms[0] && presses.filter((e) => e.t <= confirms[0].sent + 2).at(-1);
  const buttons = L.filter((e) => e.type === "button");
  return {
    ...extra, size: h.size, presses: presses.map((e) => rel(e.t)), repeat: presses.some((e) => e.repeat), trusted: presses.every((e) => e.trusted),
    preview_ms: previews.map((n) => n.ms), painted: painted.map((e) => rel(e.t)), warning: painted.at(-1)?.warning ?? null,
    previews: previews.length, confirms: confirms.length, confirm_status: confirms.map((n) => n.status), confirm_at: confirms.map((n) => rel(n.sent)),
    painted_to_confirm_press_ms: press ? (seen ? Math.round(press.t - seen.t) : "before paint") : null,
    before, after, moved: after.pump > before.pump, ended: await label(h.page),
    second_press_on: presses[1]?.on ?? null, boxes: [...new Set(buttons.filter((b) => b.box).map((b) => `${b.label}@${b.box}`))], body: L.some((e) => e.type === "active" && e.active === "BODY"),
  };
}
export { sleep, held };
