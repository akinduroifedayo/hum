// Where does the confirm button appear, against the review button it replaces? One review per window size.
import { writeFileSync } from "node:fs"; import { HEAD, freshSite, pair, world } from "./api.mjs"; import * as d from "./drive.mjs";
const w = await freshSite(await world()), b = await d.chromium.launch(), h = await d.openPage(b, 320), res = [];
for (const flow of ["fill", "move"]) for (const [width, height] of [[320, 720], [390, 844], [560, 800], [700, 900], [768, 1024], [1024, 768], [1280, 720], [1366, 640], [1440, 900], [1440, 500]]) {
  try { const p = await pair(w, "O"); await h.page.setViewportSize({ width, height }); await d.toReview(h, w, p, flow); const a = await d.main(h.page).boundingBox(); await h.page.keyboard.press("Enter"); await d.until(h.page, d.ACTION[flow]); await d.sleep(150); const c = await d.main(h.page).boundingBox(); const x = a.x + a.width / 2, y = a.y + a.height / 2;
  const r = { head: HEAD, flow, window: `${width}x${height}`, review: [a.x, a.y, a.width, a.height].map(Math.round), confirm: [c.x, c.y, c.width, c.height].map(Math.round), middle_of_review_hits_confirm: x >= c.x && x <= c.x + c.width && y >= c.y && y <= c.y + c.height }; res.push(r); console.log(JSON.stringify(r)); } catch (e) { console.log(flow, width, String(e).slice(0, 150)); }
}
await b.close(); writeFileSync("results/overlap-new.json", JSON.stringify(res, null, 1));
