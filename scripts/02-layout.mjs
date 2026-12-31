import { chromium, open, go, shot, text, overflow, logs, S, seed, A } from "./lib.mjs";
const b = await chromium.launch(); const out = [];
const views = { p1: [{}], ended: [{ from: "2026-11-30", to: "2026-12-13" }], unknown: [{}, S.F05], year: [{ dates: "year" }], none: [{}, S.W09], future: [{ from: "2027-02-01", to: "2027-02-10" }], refused: [{}, S.A08], zero: [{ asset: seed.w2 }, S.W09], weeks: [{ dates: "days84" }], day: [{ from: "2026-12-16", to: "2026-12-16" }], partweek: [{ from: "2026-12-11", to: "2026-12-31" }, S.F05], returned: [{ kind: "returned", from: "2026-11-01", to: "2026-12-31" }], row: [{ row: "2026-12-21" }] };
const run = async (w, h, theme, names, extra = {}, tag = "") => { const p = await open(b, { w, h, theme, ...extra });
  for (const n of names) { await go(p, ...views[n]); const f = `${n}-${w}-${theme}${tag}`; await shot(p, f); const o = await overflow(p); out.push([f, JSON.stringify(o)]);
    if (w === 1440 && theme === "light") out.push([n, ...(await text(p, ".wkr-headline,.wkr-why,.wkr-sum,.wkr-note,.wkr-jobs-top,.wkr-later,.wkr-none,.wkr-now,.wkr-gap,.wkr-word,.pm-empty,.wkr-table tr"))]); }
  await p.context().close(); };
const all = Object.keys(views);
await Promise.all([ run(1440, 1100, "light", all), run(1440, 1100, "dark", ["p1", "unknown", "ended", "year"]),
  (async () => { await run(1200, 1100, "light", ["p1"]); await run(1024, 1100, "light", ["p1", "year"]); await run(768, 1500, "light", ["p1", "unknown"]); await run(720, 1500, "light", ["p1", "row"], { deviceScaleFactor: 2 }, "-zoom200"); })(),
  (async () => { for (const w of [390, 320]) { await run(w, 1900, "light", ["p1", "unknown", "ended"]); await run(w, 1900, "dark", ["p1"]); } })() ]);
for (const o of out) console.log(o.join(" | ")); console.log(JSON.stringify(logs.filter((l) => !String(l).includes("monitor/") && !String(l).includes("first-week")))); await b.close();
