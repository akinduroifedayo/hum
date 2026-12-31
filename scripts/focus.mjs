// node focus.mjs <size> : keyboard only, answers held 1.2 s. Logs focus through every step, with screenshots and a recording. Also the deliberate-press control.
import { renameSync, writeFileSync } from "node:fs"; import { world, freshSite, pair, held } from "./api.mjs"; import * as d from "./drive.mjs";
const size = process.argv[2], out = new URL("..", import.meta.url).pathname, HOLD = 1200;
const w = await freshSite(await world()), b = await d.chromium.launch(), steps = [];
const t0 = Date.now(), h = await d.openPage(b, size, { route: true, scale: 2, video: "/tmp/fv" + size }), pg = h.page;
const state = () => pg.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e), r = e.getBoundingClientRect(), m = document.querySelector("dialog.wo-kit-dialog button[type=submit]"), dlg = document.querySelector("dialog.wo-kit-dialog"); const c = m && getComputedStyle(m);
  return { active: e === document.body ? "BODY" : `${e.tagName.toLowerCase()}:${(e.getAttribute("aria-label") ?? e.textContent).trim().slice(0, 50)}`, focus_visible: e.matches(":focus-visible"), ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} offset ${s.outlineOffset} / ${s.boxShadow.slice(0, 60)}`, on_screen: r.top >= 0 && r.bottom <= innerHeight,
    main: m ? { label: m.textContent, aria_disabled: m.getAttribute("aria-disabled"), disabled: m.disabled, color: c.color, background: c.backgroundColor, opacity: c.opacity } : null, busy: dlg?.querySelector(".is-busy") ? true : false }; });
const shot = (n) => pg.screenshot({ path: `${out}screenshots/${n}-${size}.png` });
async function step(name, key, { shotBusy, shotAfter, hold = HOLD } = {}) {
  const before = await state(); await d.clearLog(pg); const at = (Date.now() - t0) / 1000;
  await pg.keyboard.press(key); await d.sleep(Math.min(400, hold / 2 + 100)); const during = await state(); if (shotBusy) await shot(shotBusy);
  await d.sleep(hold + 700); const after = await state(); if (shotAfter) await shot(shotAfter);
  const path = (await d.log(pg)).filter((e) => e.type === "active").map((e) => e.active);
  steps.push({ step: name, key, video_second: +at.toFixed(1), before, during, after, path, reached_body: path.includes("BODY") || [before, during, after].some((s) => s.active === "BODY") });
}
const slow = (o = {}) => { h.ctl.preview = { delay: HOLD }; h.ctl.confirm = { delay: HOLD, ...o }; };
// 1. Review, read, a stale confirm, a refresh that fails, Refresh, a new review, a deliberate confirm.
let p = await pair(w, "F", { sourceCheck: false }); await d.toReview(h, w, p); slow();
await step("Review change", "Enter", { shotBusy: "review-busy", shotAfter: "review-settled-no-warning" });
await p.check(p.standby); h.ctl.read = { fail: true, delay: 500 };
await step("Fill shortage on a stale review (409)", "Enter", { shotAfter: "refresh-settled", hold: 2200 });
h.ctl.read = { delay: HOLD }; await step("Refresh", "Enter", { shotBusy: "refresh-busy", shotAfter: "refreshed-settled", hold: 2 * HOLD });
h.ctl.read = undefined; await step("Review change after Refresh", "Enter", { shotAfter: "review-warning-settled" });
let had = await held(w, p); h.net.length = 0; await d.sleep(2000);
await step("Fill shortage, deliberate, after reading (control)", "Enter", { shotBusy: "fill-busy", shotAfter: "filled" });
const control = [{ before: had, after: await held(w, p), confirms: h.net.filter((n) => n.kind === "confirm").length }];
// 2. A lost answer, then Check outcome.
p = await pair(w, "F"); await d.toReview(h, w, p); slow({ lose: "after" });
await step("Review change", "Enter"); await step("Fill shortage, answer lost", "Enter", { shotAfter: "check-outcome-settled" });
await step("Check outcome", "Enter", { shotBusy: "check-outcome-busy", shotAfter: "check-outcome-closed" });
control.push({ lost_answer: true, after: await held(w, p) });
// 3. Leaving: Cancel, and Escape, both after a review. 4. A held Enter.
for (const [name, keys] of [["Cancel", ["Shift+Tab", "Enter"]], ["Escape", ["Escape"]]]) {
  p = await pair(w, "F"); await d.toReview(h, w, p); h.ctl.preview = { delay: 0 }; await step("Review change", "Enter", { hold: 200 });
  for (const k of keys) await step(name, k, { hold: 100, shotAfter: k !== "Shift+Tab" ? name.toLowerCase() + "-asks" : undefined });
  if (await pg.getByRole("button", { name: /^(Discard|Leave)/ }).count()) { // the usual unsaved-choice question
    for (let i = 0; i < 4 && !/^button:(Discard|Leave)/.test((await state()).active); i++) await step(name + " question: Tab", "Tab", { hold: 50 });
    await step(name + " question: confirm leaving", "Enter", { hold: 100, shotAfter: name.toLowerCase() + "-returned" });
  }
  control.push({ [name]: await held(w, p) });
}
p = await pair(w, "F"); await d.toReview(h, w, p); h.net.length = 0;
for (let i = 0; i < 25; i++) { await pg.keyboard.down("Enter"); await d.sleep(33); } await pg.keyboard.up("Enter"); await d.sleep(500);
control.push({ held_enter: await held(w, p), confirms: h.net.filter((n) => n.kind === "confirm").length, label: await d.label(pg) });
const v = pg.video(); await h.context.close(); renameSync(await v.path(), `${out}recordings/focus-path-${size}.webm`); await b.close();
writeFileSync(`${out}results/focus-path-${size}.json`, JSON.stringify({ size, steps, control }, null, 1));
for (const s of steps) console.log(size, s.video_second, s.step, s.key, "| before", s.before.active, "| during", s.during.active, s.during.main && `${s.during.main.label} aria-disabled=${s.during.main.aria_disabled}`, "| after", s.after.active, "| body", s.reached_body, "ring", s.after.ring.slice(0, 45), JSON.stringify(s.path)); console.log(JSON.stringify(control));
