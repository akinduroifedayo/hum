// node x11.mjs <flow> <dx> <gap> <runs> [presses] [name] : headed Chrome on an X display, real mouse events from xdotool. Chrome itself decides the click count. With a name, records the screen.
import { appendFileSync } from "node:fs"; import { execFileSync, spawn } from "node:child_process"; import { HEAD, freshSite, held, pair, world } from "./api.mjs"; import * as d from "./drive.mjs";
const [flow, dx, gap, runs, n = "2", name] = process.argv.slice(2), X = (...a) => execFileSync("xdotool", a.map(String));
const w = await freshSite(await world()), b = await d.chromium.launch({ headless: false, args: ["--window-position=0,0", "--window-size=520,860"] }), h = await d.openPage(b, 320), pg = h.page;
for (let i = 0; i < runs; i++) {
  const p = await pair(w, name ? "Demo" : "X"); await d.toReview(h, w, p, flow); const before = await held(w, p);

  const bx = await d.main(pg).boundingBox(), org = globalThis.origin ??= await find(); const x = Math.round(org[0] + bx.x + bx.width / 2), y = Math.round(org[1] + bx.y + bx.height / 2);
  X("mousemove", x, y); await d.sleep(name ? 1500 : 250); let ff; const file = `recordings/${name}.webm`;
  if (name) { ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "x11grab", "-framerate", "30", "-video_size", "320x720", "-i", `${process.env.DISPLAY}+${org[0]},${org[1]}`, "-c:v", "libvpx", "-b:v", "1500k", file], { stdio: ["pipe", "inherit", "inherit"] }); await d.sleep(2500); }
  await d.clearLog(pg); h.net.length = 0; const seq = []; for (let k = 0; k < n; k++) seq.push(...(k ? ["sleep", (gap - 30) / 1000, "mousemove", x + (k % 2) * dx, y] : []), "mousedown", 1, "sleep", 0.03, "mouseup", 1);
  X(...seq); await d.sleep(name ? 3500 : 800); const r = await d.record(h, w, p, flow, before, { case: "x11", pointer: true, input: `real mouse, moves ${dx} px`, count: Number(n), mode: "natural", gap: Number(gap) });
  if (name) { ff.stdin.write("q"); await new Promise((q) => ff.on("exit", q)); await pg.screenshot({ path: `screenshots/${name}-after.png` }); }
  appendFileSync(`results/x11-${HEAD}.jsonl`, JSON.stringify(r) + "\n"); console.log(HEAD, flow, "dx", dx, "gap", gap, "n", n, "moved", r.moved, "detail", r.clicks.map((c) => c.detail), "paint->press", r.paint_to_confirming_press_ms, "painted", r.painted, "trusted", r.trusted, r.ended);
}
async function find() { // move the pointer, and ask the page where it saw it
  await pg.evaluate(() => { window.__m = null; addEventListener("mousemove", (e) => { window.__m = [e.clientX, e.clientY]; }, true); }); X("mousemove", 160, 400); await d.sleep(150); X("mousemove", 164, 404); await d.sleep(250); const m = await pg.evaluate(() => window.__m); if (!m) throw new Error("page did not see the pointer"); return [164 - m[0], 404 - m[1]]; }
await b.close();
