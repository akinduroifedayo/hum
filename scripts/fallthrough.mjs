// After a deliberate double click on the confirm button at 320, does the second click reach the page under the closed sheet?
import { appendFileSync } from "node:fs"; import { HEAD, freshSite, held, pair, world } from "./api.mjs"; import * as d from "./drive.mjs";
const w = await freshSite(await world()), b = await d.chromium.launch(), h = await d.openPage(b, 320);
for (const gap of [100, 150, 200, 250, 300]) { const p = await pair(w, "N"); await d.toReview(h, w, p, "fill"); await h.page.keyboard.press("Enter"); await d.until(h.page, "Fill shortage"); await d.sleep(1200); await d.clearLog(h.page); h.net.length = 0; await d.presses(h, "mouse", gap, 2); await d.sleep(1200);
  const r = { head: HEAD, gap, held: await held(w, p), confirms: h.net.filter((n) => n.kind === "confirm").length, path: new URL(h.page.url()).pathname + new URL(h.page.url()).search.replace(/[0-9a-f-]{36}/g, "<id>"), left_the_job: !(await h.page.getByRole("heading", { name: "Parts", exact: true }).count()) }; appendFileSync("results/fallthrough.jsonl", JSON.stringify(r) + "\n"); console.log(JSON.stringify(r)); }
await b.close();
