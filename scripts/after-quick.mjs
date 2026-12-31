// node after-quick.mjs <out> <size> : where is focus 3 s after a double Enter (150 ms) has moved the part?
import { appendFileSync } from "node:fs"; import { world, freshSite, pair, held } from "./api.mjs"; import * as d from "./drive.mjs";
const [out, size] = process.argv.slice(2), w = await freshSite(await world()), b = await d.chromium.launch(), h = await d.openPage(b, size);
for (let i = 0; i < 9; i++) { const p = await pair(w, "Q"); await d.toReview(h, w, p); await d.enters(h.page, 150); await d.sleep(3000);
  appendFileSync(out, JSON.stringify({ size, moved: (await held(w, p)).pump === 1, final: await h.page.evaluate(() => document.activeElement === document.body ? "BODY" : document.activeElement.tagName + " " + document.activeElement.textContent.slice(0, 16)) }) + "\n"); }
await b.close();
