// node matrix.mjs <out> <size> <key|mouse> <natural|delayed> : quick presses on Review change, a fresh pair of jobs per run.
import { appendFileSync } from "node:fs"; import { world, freshSite, pair, held } from "./api.mjs"; import * as d from "./drive.mjs";
const [out, size, input, mode] = process.argv.slice(2);
const gaps = [60, 80, 100, 120, 150], plan = [];
if (mode === "natural") { if (process.argv[6] !== "dbl") for (let i = 0; i < Number(process.env.RUNS ?? 4); i++) for (const gap of gaps) plan.push({ gap }); else for (let i = 0; i < 5; i++) plan.push({ gap: 0, dbl: true }); }
// About 35 ms pass between the answer and the paint, so these aim the paint just at, and then after, the second press.
else for (let i = 0; i < 3; i++) for (const gap of gaps) plan.push({ gap, aim: "at", delay: Math.max(0, gap - 35) }, { gap, aim: "after press", delay: gap + 60 });
const w = await freshSite(await world()), b = await d.chromium.launch(), h = await d.openPage(b, size, { route: mode === "delayed" });
for (const s of plan) {
  const p = await pair(w, "M"); await d.toReview(h, w, p); const before = await held(w, p); await d.clearLog(h.page);
  if (s.delay !== undefined) h.ctl.preview = { delay: s.delay };
  if (s.dbl) { const x = await d.main(h.page).boundingBox(); await h.page.mouse.dblclick(x.x + x.width / 2, x.y + x.height / 2); }
  else await (input === "key" ? d.enters : d.clicks)(h.page, s.gap);
  await d.sleep(600 + (s.delay ?? 0));
  appendFileSync(out, JSON.stringify(await d.record(h, w, p, before, { ...(process.env.HEAD_NAME ? { head: process.env.HEAD_NAME } : {}), case: "review change", input: s.dbl ? "double-click" : input, ...(input === "mouse" ? { input: s.dbl ? "double-click" : "mouse" } : {}), mode, ...s })) + "\n");
}
await b.close();
