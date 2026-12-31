// Synthetic history for the Work report (#1707) in a throwaway verify-hum database.
// Usage: node seed.mjs <checkout> <database-url>
// Orders are made and moved with Hum's own createRecord/updateRecord, so every
// database rule runs. The add-only event and audit rows are then backdated in
// bulk, as on() does in apps/server/test/work-movement-1707.test.ts.
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
const [checkout, url] = process.argv.slice(2);
const require = createRequire(`${checkout}/apps/server/package.json`);
const pg = require("pg");
const { createRecord, updateRecord, withActor } = await import(`${checkout}/packages/db/src/index.ts`);
const { workTypes, DEFAULT_PICK_LISTS } = await import(`${checkout}/packages/session/src/index.ts`);
const pool = new pg.Pool({ connectionString: url, max: 6 });
let s = 1707; const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const DAY = 86400e3, NOW = Date.now();
const day = (t) => new Date(t).toISOString().slice(0, 10);
const at = (d, h = 15, m = 0) => Date.parse(`${d}T00:00:00Z`) + h * 3600e3 + m * 60e3;
const q = async (sql, v) => (await pool.query(sql, v)).rows;
const [{ id: D02, organisation_id: org }] = await q("SELECT id, organisation_id FROM site WHERE code='D02'");
const person = Object.fromEntries((await q("SELECT id,name FROM person")).map((r) => [r.name.split(" ")[0], r.id]));
const { Ada, Priya, Dana, Marco, Ahmed } = person;
const crewA = (await q("SELECT id FROM site_crew WHERE name='Crew A'"))[0].id;
const REASON = "Belt still slips";
const plans = []; // {id, times[]}: the nth event of an order happened at times[n]
const make = (ctx, title, steps, over = {}) => withActor(pool, Priya, async (tx) => {
  const [first, ...rest] = steps; const id = randomUUID();
  await createRecord(tx, "work_order", { id, site_id: ctx.site, title, work_type: "corrective", urgency: "normal", priority: 3, status: "approved",
    target_from: new Date(first[1]).toISOString(), finish_by: new Date(NOW + 9 * DAY).toISOString(), ...over, scheduled_day: undefined });
  const times = [first[1]];
  for (const [to, t] of rest) {
    if (to === "scheduled" && over.scheduled_day !== null)
      await updateRecord(tx, "work_order", id, { scheduled_day: over.scheduled_day ?? day(t), scheduled_shift_id: ctx.shift });
    if (to === "on_hold") {
      const [{ status }] = (await tx.client.query("SELECT status FROM work_order WHERE id=$1", [id])).rows;
      await createRecord(tx, "work_order_hold", { site_id: ctx.site, work_order_id: id, reason_key: "parts", reason: "Waiting for parts", from_status: status, started_at: new Date().toISOString(), held_by_name: "Priya Nair" });
    }
    if (to === "cancelled" || to === "back") await tx.client.query("SELECT set_config('hum.reason',$1,true)", [REASON]);
    await updateRecord(tx, "work_order", id, { status: to === "back" ? "in_progress" : to });
    if (to === "cancelled" || to === "back") await tx.client.query("SELECT set_config('hum.reason','',true)");
    times.push(t);
  }
  plans.push({ id, times }); return id;
});
const path = (from, to, end) => { // approved ... `end`, spread from..to
  const all = ["approved", "planned", "scheduled", "in_progress", "complete", "closed"];
  const n = all.indexOf(end);
  return all.slice(0, n + 1).map((st, i) => [st, i === n ? to : from + Math.round(((to - from) * i) / (n + 1))]);
};
const closeouts = (site) => withActor(pool, "system:migration", async (tx) => {
  if ((await tx.client.query("SELECT 1 FROM site_closeout_setting WHERE site_id=$1", [site])).rowCount) return;
  await createRecord(tx, "site_closeout_setting", { site_id: site, rules: JSON.stringify(Object.fromEntries(workTypes.map((t) => [t, { required: [], close_automatically: false }]))), lists: JSON.stringify(DEFAULT_PICK_LISTS) });
});
const shiftOf = (site) => withActor(pool, Ada, async (tx) => (await createRecord(tx, "site_shift", { site_id: site, name: "Every day", start_time: "06:00", end_time: "14:00", rotation_kind: "weekly", days_of_week: [1, 2, 3, 4, 5, 6, 7], effective_on: "2020-01-01" })).id);
const TITLES = ["Replace worn drive belt","Grease main bearings","Fix air leak at manifold","Inspect guard interlock","Align infeed conveyor","Replace photo-eye","Tighten chain tensioner","Repair hydraulic hose","Calibrate checkweigher","Replace gearbox oil","Clear jam and check rollers","Repair door seal","Replace contactor","Check motor current draw","Fix label applicator arm","Replace vacuum cups"];

// ---- D02: a year of history
await closeouts(D02);
const main = { site: D02, shift: await shiftOf(D02) };
const loc = Object.fromEntries((await q("SELECT id,name FROM location WHERE site_id=$1", [D02])).map((r) => [r.name, r.id]));
const asset = Object.fromEntries((await q("SELECT id,name FROM asset WHERE site_id=$1", [D02])).map((r) => [r.name, r.id]));
const LONG_ASSET = "Secondary carton erector and case sealer with integrated hot-melt adhesive supply, north side of the mezzanine";
const LONG_PLACE = "Packaging Hall north mezzanine, beside the palletizer infeed and glue store";
const LONG_PERSON = "Bartholomew Featherstonehaugh-Montgomery-Wolstenholme";
let bart;
await withActor(pool, Ada, async (tx) => {
  loc[LONG_PLACE] = (await createRecord(tx, "location", { site_id: D02, name: LONG_PLACE, parent_id: loc["Packaging Hall"] })).id;
  const add = async (key, name, l) => { asset[key] = (await createRecord(tx, "asset", { site_id: D02, name, location_id: l })).id; };
  await add("Line 3", "Line 3", loc["Line 3"]);
  await add("twin1", "Conveyor C-7", loc["Line 3"]);
  await add("twin2", "Conveyor C-7", loc["Dock 1"]);
  await add("long", LONG_ASSET, loc[LONG_PLACE]);
  bart = (await createRecord(tx, "person", { organisation_id: org, name: LONG_PERSON })).id;
  await createRecord(tx, "site_member", { site_id: D02, person_id: bart, roles: ["Technician"] });
});
const plain = ["Drive Motor M-304", "Cooling Fan F-304", "Palletizer PZ-1", "Dock Leveller DL-1", "twin1", "twin2"];
const people = [Dana, Marco, Ahmed, null];
const jobs = [];
const TODAY = day(NOW - 6 * 3600e3);
let open = 0;
for (let d = "2025-12-20"; d < TODAY; d = day(at(d) + DAY)) {
  const wd = new Date(at(d)).getUTCDay();
  const n = wd === 0 || wd === 6 ? (rnd() < 0.5 ? 1 : 0) : 2 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) {
    const a = at(d, 13 + Math.floor(rnd() * 9), Math.floor(rnd() * 60));
    const life = (0.3 + rnd() * rnd() * 22) * DAY; let f = a + life;
    f = at(day(f), 13 + Math.floor(rnd() * 9), Math.floor(rnd() * 60)); if (f <= a) f = a + 2 * 3600e3;
    const over = { asset_id: asset[pick(plain)], priority: 1 + Math.floor(rnd() * 4), lead_id: pick(people) };
    const title = pick(TITLES);
    if (f < NOW - 0.6 * DAY) {
      const r = rnd();
      if (r < 0.05) jobs.push([title, [["approved", a], ["cancelled", f]], over]);
      else if (r < 0.09 && f + 3 * DAY < NOW) jobs.push([title, [...path(a, f, "complete"), ["back", f + 1.1 * DAY], ["complete", f + 2.2 * DAY], ["closed", f + 2.3 * DAY]], over]);
      else jobs.push([title, path(a, f, "closed"), over]);
    } else {
      const k = open++; const end = ["approved", "planned", "in_progress", "scheduled", "on_hold", "approved"][k % 6];
      const late = k % 5 < 2; if (late) over.finish_by = new Date(Math.max(a + 3600e3, NOW - (1 + (k % 4)) * DAY)).toISOString();
      const mid = Math.min(NOW - 3600e3, a + 0.7 * DAY);
      const steps = end === "on_hold" ? [...path(a, mid - 600e3, "in_progress"), ["on_hold", mid]] : path(a, mid, end);
      over.scheduled_day = k % 2 ? "2026-12-31" : "2026-12-23";
      jobs.push([title, steps, over]);
    }
  }
}
// waiting for sign-off, finished in the last few days
for (let i = 0; i < 5; i++) jobs.push([pick(TITLES), path(at("2026-12-1" + i), at("2026-12-2" + (4 + i), 18), "complete"), { asset_id: asset[plain[i]] }]);
// The same name: asset Line 3 at location Line 3, and Dana Reyes
const L = asset["Line 3"], W = "2026-12-30", late = (d) => new Date(at(d)).toISOString();
const sp = [
  ["Line 3 guard rail loose", path(at("2026-12-21"), at("2026-12-28", 16), "in_progress"), { asset_id: L, lead_id: Dana, finish_by: late("2026-12-29"), scheduled_day: W }],
  ["Line 3 emergency stop sticks", path(at("2026-12-22"), at("2026-12-22"), "approved"), { asset_id: L, lead_id: Dana, finish_by: late("2026-12-28") }],
  ["Line 3 drip tray full", path(at("2026-12-23"), at("2026-12-24"), "scheduled"), { asset_id: L, lead_id: Dana, scheduled_day: W }],
  ["Line 3 crew walkdown", path(at("2026-12-23"), at("2026-12-24"), "planned"), { asset_id: L, crew_id: crewA, finish_by: late("2026-12-29") }],
  ["Line 3 belt tracking", path(at("2026-12-20"), at("2026-12-21"), "planned"), { asset_id: L, lead_id: Marco, assignee_ids: "[]", finish_by: late("2026-12-27") }],
  ["Line 3 sensor bracket", path(at("2026-12-19"), at("2026-12-21"), "planned"), { asset_id: L, lead_id: Ahmed, finish_by: late("2026-12-27") }],
  ["Palletizer beside Line 3 noisy", path(at("2026-12-19"), at("2026-12-21"), "planned"), { asset_id: asset["Palletizer PZ-1"], lead_id: Dana, finish_by: late("2026-12-27") }],
  ["Asset: Line 3 · Location: Line 3 · Assigned to: Dana Reyes, copied words", path(at("2026-12-18"), at("2026-12-21"), "planned"), { asset_id: asset["Dock Leveller DL-1"], lead_id: Dana, finish_by: late("2026-12-26") }],
  ["Line 3 floor paint, no asset", path(at("2026-12-18"), at("2026-12-21"), "planned"), { asset_id: null, location_id: loc["Line 3"], lead_id: Dana, finish_by: late("2026-12-26") }],
  ["Rebuild the hot-melt adhesive supply, replace every nozzle, purge the lines and check each safety relief valve before the next production run starts", path(at("2026-12-17"), at("2026-12-21"), "in_progress"), { asset_id: asset.long, lead_id: bart, finish_by: late("2026-12-25"), scheduled_day: "2026-12-22" }],
  ["Conveyor twin at the line", path(at("2026-12-17"), at("2026-12-21"), "planned"), { asset_id: asset.twin1, lead_id: Dana, finish_by: late("2026-12-25") }],
  ["Conveyor twin at the dock", path(at("2026-12-17"), at("2026-12-21"), "planned"), { asset_id: asset.twin2, lead_id: Dana, finish_by: late("2026-12-25") }],
];
jobs.push(...sp);
const run = async (ctx, list) => { let n = 0; await Promise.all(Array.from({ length: 5 }, async () => { while (n < list.length) { const j = list[n++]; await make(ctx, ...j); } })); };
await run(main, jobs);
const planned4 = await make(main, "Line 3 lamp out", path(at("2026-12-26"), at("2026-12-27"), "scheduled"), { asset_id: L, lead_id: Dana, scheduled_day: "2026-12-29" });
// Lock this week, then finish one planned job.
await withActor(pool, Priya, async (tx) => {
  const b = (await tx.client.query("INSERT INTO planner_week_baseline (site_id, week_start) VALUES ($1,'2026-12-28') RETURNING id", [D02])).rows[0].id;
  await createRecord(tx, "planner_week", { site_id: D02, week_start: "2026-12-28", locked: true, baseline_id: b });
});
await withActor(pool, Priya, async (tx) => { await updateRecord(tx, "work_order", planned4, { status: "in_progress" }); await updateRecord(tx, "work_order", planned4, { status: "complete" }); });
plans.find((p) => p.id === planned4).times.push(at("2026-12-30", 14), at("2026-12-30", 16));

// ---- More sites
const starts = { [D02]: at("2025-12-20", 6) };
const addSite = async (name, code, start, mine = true) => {
  const site = await withActor(pool, Ada, async (tx) => (await createRecord(tx, "site", { organisation_id: org, name, code, time_zone: "America/Chicago", currency: "USD" })).id);
  starts[site] = start; await closeouts(site);
  const shift = await shiftOf(site); let a1, a2;
  await withActor(pool, Ada, async (tx) => {
    if (mine) await createRecord(tx, "site_member", { site_id: site, person_id: Priya, roles: ["Planner"] });
    const l = (await createRecord(tx, "location", { site_id: site, name: "Mixing hall" })).id;
    a1 = (await createRecord(tx, "asset", { site_id: site, name: "Mixer MX-1", location_id: l })).id;
    a2 = (await createRecord(tx, "asset", { site_id: site, name: "Mixer MX-2, idle", location_id: l })).id;
  });
  return { site, shift, a1, a2 };
};
const f = await addSite("Fort Worth Plant 05", "F05", at("2026-12-10", 16));
const fj = [];
for (let i = 0; i < 45; i++) {
  const a = Math.min(at("2026-12-10", 17) + i * 0.44 * DAY, NOW - 5 * 3600e3), o = { asset_id: f.a1 };
  if (i % 4 === 0) fj.push([pick(TITLES), path(a, a, "approved"), o]);
  else if (i === 21) fj.push([pick(TITLES), [["approved", a], ["cancelled", a + DAY]], o]);
  else if (i === 14 || i === 17) fj.push([pick(TITLES), [...path(a, a + DAY, "complete"), ["back", a + 2 * DAY], ["complete", a + 3 * DAY]], o]);
  else fj.push([pick(TITLES), path(a, Math.min(a + (1 + (i % 5)) * DAY, NOW - 3600e3), "closed"), o]);
}
await run(f, fj);
const w = await addSite("Waco Depot 09", "W09", at("2026-09-01", 16));
await run(w, [["Replace mixer seal", path(at("2026-10-05"), at("2026-10-05"), "approved"), { asset_id: w.a1 }], ["Check mixer paddles", path(at("2026-10-07"), at("2026-10-09"), "planned"), { asset_id: w.a1 }], ["Repaint floor lines", path(at("2026-10-12"), at("2026-10-12"), "approved"), { asset_id: w.a1 }], ["Swap mixer fuse", path(at("2026-10-12"), at("2026-11-10"), "closed"), { asset_id: w.a1 }]]);
const x = await addSite("Austin Plant 08", "A08", at("2026-09-01", 16), false);

// ---- Backdate (this throwaway database only)
const c = await pool.connect();
await c.query("BEGIN"); await c.query("SET LOCAL session_replication_role = replica");
await c.query("CREATE TEMP TABLE mv (wo uuid, n int, at timestamptz) ON COMMIT DROP");
const rows = plans.flatMap(({ id, times }) => times.map((t, i) => [id, i + 1, new Date(t).toISOString()]));
await c.query("INSERT INTO mv SELECT * FROM unnest($1::uuid[], $2::int[], $3::timestamptz[])", [rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2])]);
await c.query("CREATE INDEX ON mv (wo,n)");
await c.query("UPDATE work_order_event e SET created_at=mv.at, made_at=NULL FROM (SELECT id, work_order_id, row_number() OVER (PARTITION BY work_order_id ORDER BY sync_seq) n FROM work_order_event) o JOIN mv ON mv.wo=o.work_order_id AND mv.n=o.n WHERE e.id=o.id");
await c.query("UPDATE work_order w SET created_at=m.a, status_since=m.b FROM (SELECT wo, min(at) a, max(at) b FROM mv GROUP BY wo) m WHERE m.wo=w.id");
for (const [site, t] of Object.entries(starts)) await c.query("UPDATE audit_entry SET created_at=$2 WHERE site_id=$1", [site, new Date(t).toISOString()]);
await c.query("UPDATE audit_entry a SET created_at=m.b FROM (SELECT wo, max(at) b FROM mv GROUP BY wo) m WHERE a.record_id=m.wo AND a.table_name='work_order'");
await c.query("COMMIT"); c.release();
console.log(JSON.stringify({ orders: plans.length, open, sites: { D02, F05: f.site, W09: w.site, A08: x.site }, asset, loc, people: { ...person, Bart: bart }, w2: w.a2, f1: f.a1 }, null, 1));
await pool.end();
