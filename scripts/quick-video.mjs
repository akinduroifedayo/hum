// node quick-video.mjs <size> <key|mouse> : one recorded quick double press, with what the page showed. A screenshot of the review it skips is in review-warning-settled-<size>.png.
import { renameSync, writeFileSync } from "node:fs"; import { world, freshSite, pair, held } from "./api.mjs"; import * as d from "./drive.mjs";
const [size, input] = process.argv.slice(2), out = new URL("..", import.meta.url).pathname, name = input === "key" ? "double-enter" : "repeated-click";
const w = await freshSite(await world()), b = await d.chromium.launch(), p = await pair(w, "Demo"), t0 = Date.now();
const h = await d.openPage(b, size, { video: "/tmp/qv" + size + input }); await d.toReview(h, w, p); const before = await held(w, p); await d.sleep(1500); await d.clearLog(h.page);
const at = (Date.now() - t0) / 1000; await (input === "key" ? d.enters : d.clicks)(h.page, 150); await d.sleep(1800);
const r = await d.record(h, w, p, before, { input, gap: 150, video_second: +at.toFixed(1) });
await h.page.getByRole("heading", { name: "Parts", exact: true }).first().scrollIntoViewIfNeeded(); await h.page.screenshot({ path: `${out}screenshots/after-${name}-${size}.png` }); await d.sleep(1000);
const v = h.page.video(); await h.context.close(); renameSync(await v.path(), `${out}recordings/${name}-${size}.webm`); await b.close();
writeFileSync(`${out}results/recorded-${name}-${size}.json`, JSON.stringify(r, null, 1)); console.log(size, name, r.video_second, r.moved, r.painted, r.presses, r.painted_to_confirm_press_ms, r.ended);
