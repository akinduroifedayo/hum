// node recovery.mjs <out> <fill|move> <size> <refresh|lost-applied|lost-unapplied|confirm|deliberate> <input:count,...> [gaps]
// refresh and lost-*: quick presses on Refresh or Check outcome. confirm: quick presses on the confirm button after 1.2 s of reading. deliberate: one press after 1.2 s.
import { appendFileSync } from "node:fs"; import { freshSite, held, pair, world } from "./api.mjs"; import * as d from "./drive.mjs";
const [out, flow, size, kase, plan, gapList = "60,80,100,120,150"] = process.argv.slice(2);
const touch = plan.includes("tap"), w = await freshSite(await world()), b = await d.chromium.launch(), h = await d.openPage(b, size, { route: true, touch, mobile: touch }), pg = h.page;
const text = async () => (await d.sheet(pg))?.replace(/\n+/g, " / ") ?? null;
for (const s of plan.split(",")) for (const gap of gapList.split(",").map(Number)) { const [input, count] = s.split(":");
  try {
    const recover = kase === "refresh" || kase.startsWith("lost"), p = await pair(w, "R", { sourceCheck: !recover });
    await d.toReview(h, w, p, flow); await pg.keyboard.press("Enter"); await d.until(pg, d.ACTION[flow]); await d.sleep(recover ? 350 : 1200);
    const first = await text(); await d.toMain(pg);
    if (kase === "refresh") { await p.check(p.standby); h.ctl.read = { fail: true }; await pg.keyboard.press("Enter"); await d.until(pg, "Refresh"); await d.sleep(500); h.ctl.read = undefined; }
    if (kase.startsWith("lost")) { h.ctl.confirm = { lose: kase === "lost-applied" ? "after" : "before" }; await pg.keyboard.press("Enter"); await d.until(pg, "Check outcome"); await d.sleep(500); h.ctl.confirm = undefined; await p.check(p.standby).catch(() => {}); }
    if (recover) await d.toMain(pg);
    const started_on = await d.label(pg), message = await text(), before = await held(w, p); await d.clearLog(pg); h.net.length = 0;
    await d.presses(h, input, gap, Number(count)); await d.sleep(900);
    appendFileSync(out, JSON.stringify({ ...(await d.record(h, w, p, flow, before, { case: kase, input, count: Number(count), mode: "natural", gap })), started_on, first_review: first, message, sheet_after: await text() }) + "\n");
  } catch (e) { appendFileSync(out, JSON.stringify({ head: process.env.HEAD_NAME, flow, size, case: kase, input, count, mode: "natural", gap, error: String(e).slice(0, 300) }) + "\n"); }
}
await b.close();
