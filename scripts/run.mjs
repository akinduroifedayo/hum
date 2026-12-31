// node run.mjs <file> <flow> <size> <group> <shard/of> : every run opens the job afresh, sets the state, presses, waits for late effects and reads back commits, stock and both jobs.
import * as d from "./lib.mjs";
const [file, flow, size, group, shard = "0/1"] = process.argv.slice(2), [si, sn] = shard.split("/").map(Number), narrow = size !== "1440", big = narrow ? 1 : 0;
const INPUTS = ["mouse", "tap", "enter", "space"], cases = [];
const add = (n320, n1440, f) => { for (let i = 0; i < (narrow ? n320 : n1440); i++) cases.push(f(i)); };
const G = [80, 150, 250, 400];
if (group === "quick" || group === "quick-refresh" || group === "quick-unapplied" || group === "quick-applied") {
  const start = group === "quick" ? "review" : group.slice(6);
  const list = group === "quick" ? [["mouse", 2, 0], ["mouse", 3, 0], ["mouse", 2, 3], ["mouse", 3, 4], ["mouse", 4, 0], ["tap", 2, 0], ["tap", 3, 0], ["tap", 2, 26], ["tap", 2, 12], ["tap", 4, 0], ["enter", 2], ["enter", 3], ["space", 2], ["space", 3]] : [["mouse", 3, 4], ["mouse", 2, 0], ["tap", 3, 2], ["enter", 3], ["space", 3]];
  for (const [input, count, dx = 0] of list) add(12, 8, (i) => ({ case: "quick", start, input, count, dx, gap: G[i % 4], delay: 0 }));
  if (group === "quick") for (const input of INPUTS) add(12, 6, (i) => ({ case: "during-600ms-reply", start, input, count: 5, dx: 3, gap: [90, 130, 170, 210][i % 4], delay: 600 }));
}
if (group === "after-paint") for (const input of INPUTS) { for (const at of [0, 100, 300, 500, 575]) add(10, 5, () => ({ case: "after-paint", input, at })); if (input !== "enter") add(10, 5, (i) => ({ case: "starts-in-hold-ends-after", input, at: [100, 300, 500, 560][i % 4], until: [700, 900, 1200][i % 3] })); }
if (group === "after-paint") for (const input of ["enter", "space"]) for (const from of ["review", "confirm"]) add(10, 5, (i) => ({ case: "held-key", input, from, until: [900, 1300][i % 2] }));
if (group.startsWith("around")) { const start = group === "around" ? "review" : group.slice(7);
  for (const delay of [0, 100, 600]) for (const input of INPUTS) add(start === "review" ? 16 : 12, start === "review" ? 8 : 6, (i) => ({ case: "around", start, input, delay, zone: (start === "review" ? ["before", "same", "gap", "gap"] : ["before", "same", "gap"])[i % (start === "review" ? 4 : 3)], cpu: Math.floor(i / (start === "review" ? 4 : 3)) % 2 ? 8 : 1, step: i })); }
// Aimed at the last reply that settles Refresh or Check outcome, and the paint after it.
if (group.startsWith("settle")) for (const delay of [0, 100, 600]) for (const input of INPUTS) add(10, 5, (i) => ({ case: "around", settle: true, start: group.slice(7), input, delay, zone: ["same", "gap", "gap"][i % 3], cpu: [1, 8, 8, 1][i % 4], step: i }));
if (group === "again") for (const how of ["refresh", "second", "unapplied"]) for (const input of INPUTS) add(12, 8, (i) => ({ case: "again-" + how, how, input, at: [100, 300, 500, 575][i % 4] }));
if (group === "deliberate") for (const input of INPUTS) { add(10, 5, () => ({ case: "deliberate-1500", input, read: 1500 })); for (const soon of [50, 100, 150]) add(10, 5, () => ({ case: "deliberate-soon", input, soon })); }
if (group === "dropped") for (const input of INPUTS) for (const soon of [60, 160, 260, 420, 700]) add(10, 5, () => ({ case: "after-dropped", input, soon }));
const mine = cases.filter((_, i) => i % sn === si), touch = mine.some((c) => c.input === "tap"), needsTouch = (c) => c.input === "tap";
const w0 = await d.world(), b = await d.chromium.launch(); const pages = {}; let w, p, n = 0;
const fresh = async () => { if (!w || n++ >= 14) { w = await d.freshSite(w0); n = 0; } p = await d.pair(w, "R"); };
await fresh(); const gapWidth = { 1: 14, 8: 130 };
for (const c of mine) {
  const h = (pages[needsTouch(c)] ??= await d.open(size, { touch: needsTouch(c), browser: b })), { page, ctl } = h;
  try {
    await h.cpu(1); const press = d.presser(h), key = ["enter", "space"].includes(c.input);
    await d.toReview(h, w, p, flow);
    const enter = () => page.keyboard.press("Enter"), review = async () => { const P = h.nextPaint(); await enter(); return P; }, tabs = async () => { const k = await page.evaluate(() => { const g = document.querySelector("dialog.wo-kit-dialog[open]"), m = g.querySelector(".at-dialog-foot .hum-btn--primary"), a = document.activeElement; return [...g.querySelectorAll("button, input")].filter((e) => !e.disabled && e.tabIndex >= 0 && e.getClientRects().length && (a.compareDocumentPosition(e) & 4)).indexOf(m) + 1; }); for (let i = 0; i < k; i++) await page.keyboard.press("Tab"); };
    const toStale = async (fail) => { await review(); await d.ready(page, d.ACTION[flow]); await d.toMain(page); await p.toggle(); if (fail) ctl.read = { fail: true }; await enter(); await d.ready(page, fail ? "Refresh" : d.REVIEW[flow]); await d.sleep(150); ctl.read = undefined; };
    const toLost = async (applied) => { await review(); await d.ready(page, d.ACTION[flow]); await d.toMain(page); ctl.confirm = { lose: applied ? "after" : "before" }; await enter(); await d.ready(page, "Check outcome"); await d.sleep(200); ctl.confirm = undefined; };
    const st = c.start ?? c.how; if (st === "refresh") await toStale(true); if (st === "unapplied") await toLost(false); if (st === "applied") await toLost(true); if (st === "second") await toStale(false);
    if (c.start) { if (st !== "review") await d.toMain(page); }
    const extra = { ...c }, HOLD = 25;
    if (c.how) { // On to the replacement review, then the presses.
      if (c.how === "second") { await d.toMain(page); await review(); await d.ready(page, d.ACTION[flow]); await d.toMain(page); await p.toggle(); await enter(); await d.ready(page, d.REVIEW[flow]); }
      else { await d.toMain(page); await enter(); extra.offered = await d.ready(page, d.REVIEW[flow]).then(() => true, () => false); }
      if (extra.offered === false) { extra.ended_on = await d.label(page); const before = await d.held(w, p); await d.start(h); d.save(file, await d.finish(h, w, p, before, { flow, ...extra })); await fresh(); continue; }
      await d.sleep(100); await d.toMain(page);
    }
    const before = await d.held(w, p); const xy = await d.middle(page); await d.start(h);
    if (c.case === "quick" || c.case === "during-600ms-reply") {
      if (c.delay) ctl.preview = { delay: c.delay }; const t0 = Date.now() + 15;
      for (let i = 0; i < c.count; i++) await press(c.input, t0 + i * c.gap, HOLD, [xy[0] + (i % 2) * c.dx, xy[1]]);
      await d.sleep(c.delay ? Math.max(0, c.delay - c.gap * 4) + 1100 : 1250);
    } else if (c.case === "around") {
      const kinds = st === "review" ? ["preview"] : st === "refresh" ? ["read"] : flow === "fill" ? ["preview"] : ["read"]; if (c.delay) for (const k of kinds) ctl[k] = { delay: c.delay };
      const last = c.settle ? (flow === "fill" ? /part-shortage-fills$/ : st === "refresh" ? /\/parts$/ : /part-reservations$/) : /./; if (c.settle) { kinds[0] = "read"; for (const k of kinds.slice(1)) ctl[k] = undefined; ctl.read = c.delay ? { delay: c.delay, match: last } : undefined; if (flow === "fill") ctl.preview = undefined; }
      const wait = (what) => new Promise((r) => { const f = (w, e) => { if (w === what && e.kind === kinds[0] && last.test(e.url)) { h.px.subs.delete(f); r(e); } }; h.px.subs.add(f); }), req = wait("request"), rep = wait("reply"); await h.cpu(c.cpu); const t0 = Date.now() + 10; const W = gapWidth[c.cpu]; void press(c.input, t0, 6, xy); await d.until(t0 + 7);
      const second = [xy[0] + (c.input === "mouse" ? 3 : 2), xy[1]]; let at;
      if (c.delay) { const r = (await req).at + c.delay; at = r + (c.zone === "before" ? -5 - 12 * (c.step % 5) : c.zone === "same" ? (c.step % 5) - 2 : 3 + W * (((c.step * 7) % 11) / 11)); }
      else if (c.zone === "before") at = t0 + 9 + (c.step % 4) * 3; else { const e = await rep; at = c.zone === "same" ? e.replied : e.replied + 2 + W * (((c.step * 7) % 11) / 11); }
      await press(c.input, at, 6, second); await d.sleep(c.cpu > 1 ? 700 : 250); await h.cpu(1); for (const k of kinds) ctl[k] = undefined; await d.sleep(st === "review" ? 800 : 1000);
    } else if (c.case === "held-key") {
      const P = h.nextPaint(); if (c.from === "review") { const s = Date.now(); await d.heldKey(h, c.input, s, s + c.until); if (c.input === "space") await P; } else { await press("enter", Date.now(), 10); const t = await P; await tabs(); await d.heldKey(h, c.input, Date.now(), t + c.until); } await d.sleep(1100);
    } else {
      const P = h.nextPaint(), On = h.nextOn(); void press(key ? c.input : c.input, Date.now() + 5, 15, xy); const t = await P; const conf = c.input === "mouse" || c.input === "tap" ? await d.middle(page) : null;
      if (key && c.at !== 0) await tabs();
      if (c.at !== undefined) { await press(c.input, t + c.at, c.until ? c.until - c.at : HOLD, conf); await d.until(t + Math.max(c.until ?? 0, 600) + 650); }
      else if (c.read) { await press(c.input, t + c.read, HOLD, conf); await d.sleep(900); }
      else if (c.case === "deliberate-soon") { const on = await On; await press(c.input, on + c.soon, HOLD, conf); await d.sleep(900); }
      else { await press(c.input, t + 500, HOLD, conf); const on = await On; await press(c.input, on + c.soon, HOLD, conf); await d.sleep(500); extra.first_honest_took = h.px.log.some((e) => e.kind === "confirm"); if (!extra.first_honest_took) { await press(c.input, on + c.soon + 650, HOLD, conf); await d.sleep(500); extra.next_took = h.px.log.some((e) => e.kind === "confirm"); } await d.sleep(400); }
    }
    const row = await d.finish(h, w, p, before, { flow, ...extra }); d.save(file, row);
    if (c.how || c.start === "refresh") h.last = null;
    if (row.changed || st === "applied" || st === "unapplied" || row.commits) await fresh();
  } catch (e) { d.save(file, { flow, size: Number(size), ...c, error: String(e).slice(0, 300) }); await h.cpu(1).catch(() => {}); await fresh(); }
}
for (const h of Object.values(pages)) await h.done(); await b.close();
