// node quick.mjs <out> <fill|move> <size> <plan as input:count:mode,...> [gaps] : quick presses on Review change, a fresh pair of jobs per run.
// mode: natural, near (paint aimed just before the second press), late (paint after it), or a number of ms to hold the preview reply.
import { appendFileSync } from "node:fs"; import { freshSite, held, pair, world } from "./api.mjs"; import * as d from "./drive.mjs";
const [out, flow, size, plan, gapList = "60,80,100,120,150"] = process.argv.slice(2), gaps = gapList.split(",").map(Number);
const touch = plan.includes("tap"), w = await freshSite(await world()), b = await d.chromium.launch(), h = await d.openPage(b, size, { route: /:(near|late|\d+)(,|$)/.test(plan), touch, mobile: touch });
for (const s of plan.split(",")) for (const gap of gaps) {
  const [input, count, mode] = s.split(":");
  try {
    const p = await pair(w, "Q"); await d.toReview(h, w, p, flow); const before = await held(w, p); await d.clearLog(h.page); h.net.length = 0;
    const delay = mode === "natural" ? 0 : mode === "near" ? Math.max(0, gap - 45) : mode === "late" ? gap + 60 : Number(mode);
    if (delay) h.ctl.preview = { delay };
    await d.presses(h, input, gap, Number(count)); await d.sleep(500 + delay);
    appendFileSync(out, JSON.stringify(await d.record(h, w, p, flow, before, { case: "review", input, count: Number(count), mode, gap })) + "\n");
  } catch (e) { appendFileSync(out, JSON.stringify({ head: process.env.HEAD_NAME, flow, size, case: "review", input, count, mode, gap, error: String(e).slice(0, 300) }) + "\n"); }
}
await b.close();
