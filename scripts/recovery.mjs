// node recovery.mjs <out> <size> <key|mouse> <case> <runs> : quick presses on the button after a stale review or a lost answer.
import { appendFileSync } from "node:fs"; import { world, freshSite, pair, held } from "./api.mjs"; import * as d from "./drive.mjs";
const [out, size, input, kase, runs] = process.argv.slice(2);
const w = await freshSite(await world()), b = await d.chromium.launch(), h = await d.openPage(b, size, { route: true });
const press = input === "key" ? d.enters : d.clicks, pg = h.page;
const until = (l) => pg.waitForFunction((l) => { const x = document.querySelector("dialog.wo-kit-dialog button[type=submit]"); return x?.textContent === l && !x.hasAttribute("aria-disabled"); }, l, { timeout: 6000, polling: 20 });
const sheet = () => pg.locator("dialog.wo-kit-dialog .at-dialog-body").innerText();
for (let i = 0; i < runs; i++) for (const [gap, mode] of [60, 80, 100, 120, 150].flatMap((g) => kase !== "stale" || process.env.NATURAL ? [[g, "natural"]] : [[g, "natural"], ...(i ? [] : [[g, "at"], [g, "after press"]])])) {
  // The first review has no warning. The source job then gains its Parts kitted check, so the next review has one.
  const p = await pair(w, "R", { sourceCheck: false });
  await d.toReview(h, w, p); await pg.keyboard.press("Enter"); await until("Fill shortage"); await d.sleep(700);
  const first = await sheet(); let presses = 2;
  if (kase.startsWith("stale") || kase === "refresh") {
    await p.check(p.standby); await d.sleep(150);
    if (kase === "refresh") h.ctl.read = { fail: true };
    if (kase !== "stale-confirm") {
      await pg.keyboard.press("Enter");
      await until(kase === "refresh" ? "Refresh" : "Review change"); await d.sleep(700);
      h.ctl.read = undefined;
    }
    if (kase === "stale-confirm" || kase === "refresh") presses = 3; // two, and then one more
  } else {
    h.ctl.confirm = { lose: kase === "lost-applied" ? "after" : "before" };
    await pg.keyboard.press("Enter"); await until("Check outcome"); await d.sleep(500); h.ctl.confirm = undefined;
    if (kase === "lost-unapplied") presses = 3;
  }
  if (process.env.COUNT) presses = Number(process.env.COUNT);
  const start = await d.label(pg), before = await held(w, p); await d.clearLog(pg); h.net.length = 0;
  if (mode !== "natural") h.ctl.preview = { delay: mode === "at" ? Math.max(0, gap - 35) : gap + 60 };
  await press(pg, gap, presses); await d.sleep(800);
  const r = await d.record(h, w, p, before, { case: kase, input, mode, gap, started_on: start, count: presses });
  const now = r.ended === "(closed)" ? null : await sheet();
  appendFileSync(out, JSON.stringify({ ...r, first_review: first.replace(/\n+/g, " / "), new_review_differs: r.warning === true && !first.includes("lose"), sheet_after: now?.replace(/\n+/g, " / ") ?? null, focus_after: await pg.evaluate(() => (document.activeElement === document.body ? "BODY" : document.activeElement.textContent.trim().slice(0, 40))), labels: (await d.log(pg)).filter((e) => e.type === "button").map((e) => e.label + (e.unavailable ? " (unavailable)" : "")) }) + "\n");
}
await b.close();
