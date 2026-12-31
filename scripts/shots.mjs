// The quick double Enter at one width: a recording, and screenshots of the settled review it skips.
import { world, pair, held } from "./api.mjs"; import * as d from "./drive.mjs"; import { renameSync, writeFileSync } from "node:fs";
const size = Number(process.argv[2]), out = new URL("..", import.meta.url).pathname;
const w = await world(), b = await d.chromium.launch();
const p = await pair(w, "Demo"), h = await d.openPage(b, size, { video: "/tmp/vid" + size });
const start = Date.now(); await d.toReview(h, w, p); const before = await held(w, p); await d.clearLog(h.page); await d.sleep(1500);
const at = (Date.now() - start) / 1000; await d.enters(h.page, 120); await d.sleep(2500);
const r = await d.record(h, w, p, before, { input: "key", gap: 120, video_second: at });
await h.page.screenshot({ path: `${out}screenshots/after-double-enter-${size}.png` });
const v = h.page.video(); await h.context.close(); renameSync(await v.path(), `${out}recordings/double-enter-${size}.webm`);
writeFileSync(`${out}results/recorded-double-enter-${size}.json`, JSON.stringify(r, null, 1)); console.log(JSON.stringify(r)); await b.close();
