// node focus.mjs <flow> <size> [dark] [big] [touch] : keyboard only, replies held 900 ms. Focus through every step, screenshots and a recording.
import { renameSync, writeFileSync } from "node:fs"; import { HEAD, freshSite, held, pair, world } from "./api.mjs"; import * as d from "./drive.mjs";
const [flow, size] = process.argv.slice(2), out = new URL("..", import.meta.url).pathname, HOLD = 900, tag = `${HEAD}-${flow}-${size}`;
const w = await freshSite(await world()), b = await d.chromium.launch(), t0 = Date.now(), h = await d.openPage(b, size, { route: true, video: "/srv/v-" + tag, scale: 1 }), pg = h.page, steps = [], checks = [];
const shot = (n) => pg.screenshot({ path: `${out}screenshots/${n}-${tag}.png` });
async function step(name, key, { wait = HOLD + 600, after } = {}) { await d.clearLog(pg); const video_second = +((Date.now() - t0) / 1000).toFixed(1); await pg.keyboard.press(key); await d.sleep(300); const during = await d.focus(pg); await d.sleep(wait); const end = await d.focus(pg);
  const path = (await d.log(pg)).filter((e) => e.type === "active").map((e) => e.active); if (after) await shot(after); steps.push({ step: name, key, video_second, during, after: end, main: await d.label(pg), path, reached_body: path.includes("BODY") || end.on === "BODY" || during.on === "BODY" }); }
const slow = () => { h.ctl.preview = { delay: HOLD }; h.ctl.confirm = { delay: HOLD }; };
// No warning, then stale, Refresh, a new review with a warning, a deliberate confirm.
let p = await pair(w, "F", { sourceCheck: false }); await d.toReview(h, w, p, flow); slow();
await step("review, no warning", "Enter", { after: "review-no-warning" }); await d.toMain(pg);
await p.check(p.standby); h.ctl.read = { fail: true };
await step("confirm a stale review (409)", "Enter", { after: "stale", wait: 1800 }); checks.push({ stale: await d.sheet(pg), held: await held(w, p) }); h.ctl.read = undefined;
await step("Refresh", "Enter", { after: "refreshed", wait: 1200 }); checks.push({ refreshed: await d.sheet(pg) });
await step("review again, warning", "Enter", { after: "review-warning" }); checks.push({ warning_again: await d.sheet(pg) });
await d.sleep(1200); const tabs = await d.toMain(pg); await d.sleep(500); await shot("confirm-focused"); checks.push({ tabs_to_confirm: tabs, focus: await d.focus(pg) }); h.net.length = 0;
await step("deliberate confirm", "Enter", { after: "saved", wait: 2200 }); checks.push({ held: await held(w, p), confirms: h.net.filter((n) => n.kind === "confirm").length });
// A silent stale recovery: the reads work, so the sheet refreshes itself.
p = await pair(w, "F", { sourceCheck: false }); await d.toReview(h, w, p, flow); await pg.keyboard.press("Enter"); await d.until(pg, d.ACTION[flow]); await d.toMain(pg); await p.check(p.standby);
await step("confirm a stale review, reads work", "Enter", { wait: 900, after: "auto-refreshed" }); checks.push({ auto: await d.sheet(pg), held: await held(w, p) }); await step("review after it", "Enter", { wait: 600 });
// Lost reply.
p = await pair(w, "F"); await d.toReview(h, w, p, flow); await pg.keyboard.press("Enter"); await d.until(pg, d.ACTION[flow]); await d.toMain(pg); h.ctl.confirm = { lose: "after" };
await step("confirm, reply lost", "Enter", { wait: 800, after: "lost" }); await step("Check outcome", "Enter", { wait: 1500, after: "checked" }); checks.push({ lost_then_checked: await held(w, p) });
// Leaving.
for (const [name, keys] of [["Cancel", ["Shift+Tab", "Enter"]], ["Escape", ["Escape"]]]) { p = await pair(w, "F"); await d.toReview(h, w, p, flow); await pg.keyboard.press("Enter"); await d.until(pg, d.ACTION[flow]); if (name === "Cancel") await d.toMain(pg);
  for (const k of keys) await step(name, k, { wait: 200, after: k === "Shift+Tab" ? undefined : name.toLowerCase() + "-asks" });
  const q = pg.getByRole("button", { name: /^(Discard|Leave)/ }); if (await q.count()) { for (let i = 0; i < 5 && !/^button:(Discard|Leave)/.test((await d.focus(pg)).on); i++) await pg.keyboard.press("Tab"); await step(name + ": leave", "Enter", { wait: 400, after: name.toLowerCase() + "-left" }); }
  checks.push({ [name]: await held(w, p) }); }
const v = pg.video(); await h.context.close(); renameSync(await v.path(), `${out}recordings/focus-${tag}.webm`); await b.close(); writeFileSync(`${out}results/focus-${tag}.json`, JSON.stringify({ head: HEAD, flow, size, steps, checks }, null, 1));
for (const s of steps) console.log(tag, s.video_second, s.step, "|", s.key, "| during", s.during.on.slice(0, 40), "| after", s.after.on.slice(0, 50), "scr", s.after.on_screen, "unc", s.after.uncovered, "fv", s.after.focus_visible, s.after.outline, "| main", s.main, "| body", s.reached_body);
console.log(JSON.stringify(checks));
