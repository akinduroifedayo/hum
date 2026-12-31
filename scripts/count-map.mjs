// What click count does Chrome itself give two quick presses? Real X11 mouse events (xdotool) and CDP touch, which Chrome's gesture code counts.
import { chromium } from "./drive.mjs"; import { execFileSync } from "node:child_process"; import { writeFileSync } from "node:fs";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), res = [];
const html = `<meta name=viewport content="width=device-width,initial-scale=1"><button style="position:fixed;left:20px;top:200px;width:280px;height:60px">x</button><script>window.L=[];for(const t of ["pointerdown","click"])addEventListener(t,e=>L.push([t,Math.round(e.timeStamp),e.detail,e.screenX,e.screenY,e.isTrusted]),true)</script>`;
const b = await chromium.launch({ headless: false, args: ["--window-position=0,0"] }), p = await (await b.newContext({ viewport: { width: 1000, height: 600 } })).newPage(); await p.setContent(html);
// Find where the page is on the X screen.
execFileSync("xdotool", ["mousemove", "150", "350", "click", "1"]); await sleep(700);
const off = await p.evaluate(() => { const r = [window.screenX + (outerWidth - innerWidth) / 2, window.screenY + outerHeight - innerHeight]; L.length = 0; return r; });
const bx = Math.round(off[0] + 160), by = Math.round(off[1] + 230);
for (const dx of [0, 2, 3, 4, 5, 6, 8, 12]) for (const gap of [120, 300]) { await p.evaluate(() => { L.length = 0; }); const X = bx - 40;
  execFileSync("xdotool", ["mousemove", `${X}`, `${by}`, "mousedown", "1", "sleep", "0.03", "mouseup", "1", "sleep", `${(gap - 30) / 1000}`, "mousemove", `${X + dx}`, `${by}`, "mousedown", "1", "sleep", "0.03", "mouseup", "1"]); await sleep(700);
  const L = await p.evaluate(() => L), d = L.filter((e) => e[0] === "pointerdown"); res.push({ input: "x11 mouse", dx, gap: d[1]?.[1] - d[0]?.[1], details: L.filter((e) => e[0] === "click").map((e) => e[2]), trusted: L.every((e) => e[5]) }); }
for (const n of [3, 4, 5]) { await p.evaluate(() => { L.length = 0; }); execFileSync("xdotool", ["mousemove", `${bx}`, `${by}`, "click", "--repeat", `${n}`, "--delay", "110", "1"]); await sleep(700); res.push({ input: "x11 mouse", presses: n, details: await p.evaluate(() => L.filter((e) => e[0] === "click").map((e) => e[2])) }); }
await b.close();
const b2 = await chromium.launch(), c = await b2.newContext({ viewport: { width: 320, height: 720 }, hasTouch: true, isMobile: true }), q = await c.newPage(); await q.setContent(html); const cdp = await c.newCDPSession(q);
const tap = async (x, y) => { await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await sleep(30); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
for (const dx of [0, 5, 10, 15, 20, 25, 30, 40, 60]) for (const gap of [120, 200, 280, 350, 450]) { await q.evaluate(() => { L.length = 0; }); await tap(110, 230); await sleep(gap - 30); await tap(110 + dx, 230); await sleep(800); const L = await q.evaluate(() => L), d = L.filter((e) => e[0] === "pointerdown"); res.push({ input: "touch", dx, gap: d[1]?.[1] - d[0]?.[1], details: L.filter((e) => e[0] === "click").map((e) => e[2]) }); }
for (const n of [3, 4, 5]) { await q.evaluate(() => { L.length = 0; }); for (let i = 0; i < n; i++) { await tap(150, 230); await sleep(90); } await sleep(700); res.push({ input: "touch", presses: n, details: await q.evaluate(() => L.filter((e) => e[0] === "click").map((e) => e[2])) }); }
await b2.close(); writeFileSync("results/click-counts.json", res.map((r) => JSON.stringify(r)).join("\n") + "\n"); for (const r of res) console.log(JSON.stringify(r));
