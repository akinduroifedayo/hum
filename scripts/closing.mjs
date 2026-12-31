// node closing.mjs <out> <size> <head> <runs> : read the review for 1.5 s, confirm once with Enter, and see where focus is 2 s after the sheet closes.
import { appendFileSync } from "node:fs"; import { world, freshSite, pair, held } from "./api.mjs"; import * as d from "./drive.mjs";
const [out, size, head, runs] = process.argv.slice(2);
const w = await freshSite(await world()), b = await d.chromium.launch(), h = await d.openPage(b, size);
for (let i = 0; i < runs; i++) {
  const p = await pair(w, "C"); await d.toReview(h, w, p); await h.page.keyboard.press("Enter"); await d.sleep(1500);
  const before = await held(w, p); await d.clearLog(h.page); h.net.length = 0; const t = Date.now();
  await h.page.keyboard.press("Enter"); await d.sleep(2000);
  const L = await d.log(h.page), after = await held(w, p);
  appendFileSync(out, JSON.stringify({ head, size, before, after, confirms: h.net.filter((n) => n.kind === "confirm").length, focus_path: L.filter((e) => e.type === "active").map((e) => `${Math.round(e.t - t)}ms ${e.active.slice(0, 22)}`), focus_events: L.filter((e) => e.type.startsWith("focus")).map((e) => `${Math.round(e.t - t)}ms ${e.type} ${e.on.slice(0, 22)}`), final: await h.page.evaluate(() => document.activeElement === document.body ? "BODY" : document.activeElement.tagName + " " + document.activeElement.textContent.slice(0, 16)) }) + "\n");
}
await b.close();
