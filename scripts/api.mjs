// Invented data only, made through Hum's own HTTP API.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
export const API = "http://127.0.0.1:4867";
const FIX = process.env.CHECKOUT ?? "/srv/hum-verify.KAsisk/checkout";
export const password = /const password = "(.*)"/.exec(readFileSync(FIX + "/scripts/dev-fixture.mjs", "utf8"))[1];
async function signIn(email) {
  const r = await fetch(API + "/api/auth/sign-in", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, client: "phone", device_id: randomUUID() }) });
  const j = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(j));
  return async (method, path, body) => {
    const r = await fetch(API + path, { method, headers: { authorization: "Bearer " + j.token, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const t = await r.text();
    if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t.slice(0, 400)}`);
    return t ? JSON.parse(t) : null;
  };
}
export async function world() {
  const admin = await signIn("ada.admin@example.test"), priya = await signIn("priya.nair@example.test");
  const sites = await priya("GET", "/api/sites");
  const site = (sites.sites ?? sites).find((s) => s.code === "D02").id;
  const locs = await priya("GET", `/api/sites/${site}/locations`);
  const loc = (locs.locations ?? locs)[0].id;
  return { admin, priya, site, loc };
}
/** A new, small site for a batch of runs, so page loads stay quick: Priya plans there and it has no storekeeper. */
export async function freshSite(w) {
  let site;
  for (let i = 0; !site; i++) { const code = Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]).join("");
    try { site = idOf(await w.admin("POST", "/api/sites", { name: `Test Plant ${code}`, code, time_zone: "America/Chicago", currency: "USD" }), "site"); } catch (e) { if (i > 5 || !/code_taken/.test(e)) throw e; } }
  const ppl = await w.admin("GET", `/api/people?site=${w.site}`);
  const priya = (ppl.people ?? ppl.members ?? ppl).find((p) => p.name === "Priya Nair");
  await w.admin("PATCH", `/api/people/${priya.id}/roles`, { scope: "site", site_id: site, roles: ["Planner"], from: [] });
  const loc = idOf(await w.admin("POST", `/api/sites/${site}/locations`, { name: "Pump House", parent_id: null }), "location");
  await w.admin("PUT", `/api/sites/${site}/part-kitting`, { allow_reserved_as_kitted: true });
  return { ...w, site, loc };
}
const idOf = (o, k) => (o[k] ?? o).id;
let n = 0;
/** One part with `stock`; "standby" holds it and is Ready; "pump" is short of it. */
export async function pair(w, tag, { sourceCheck = true, stock = 1, long } = {}) {
  const u = `${tag} ${Date.now().toString(36)}${++n}`;
  const store = await w.admin("POST", `/api/sites/${w.site}/storerooms`, { name: `Store ${u}` });
  const bin = await w.admin("POST", `/api/sites/${w.site}/storerooms/${idOf(store, "storeroom")}/bins`, { name: "A01" });
  const part = await w.admin("POST", `/api/sites/${w.site}/parts`, { name: `Shaft seal ${u}`, stock_unit: "each" });
  const pid = idOf(part, "part");
  const pb = await w.admin("POST", `/api/sites/${w.site}/parts/${pid}/bins`, { bin_id: idOf(bin, "bin") });
  await w.admin("POST", `/api/sites/${w.site}/parts/opening-balances`, { source: "person", rows: [{ source_ref: u, part_id: pid, bin_id: idOf(bin, "bin"), quantity: stock, unit_cost: 2 }] });
  const placement = pb.part_bin_id ?? pb.part_bin?.id ?? pb.placement?.id ?? pb.id;
  const job = async (title) => idOf(await w.priya("POST", `/api/sites/${w.site}/work-orders`, { asset_id: null, location_id: w.loc, title: `${title} ${u}`, work_type: "corrective", sub_type_id: null, description: null, estimated_hours: 2, urgency: "normal" }), "work_order");
  const standby = await job(long ?? "Standby pump service"), pump = await job(long ? long.replace("Standby", "Feed") : "Feed pump repair");
  const reserve = (order, quantity) => w.priya("POST", `/api/work-orders/${order}/part-reservations`, { kind: "reserve_part", reservation_id: randomUUID(), part_bin_id: placement, quantity });
  await reserve(standby, stock); await reserve(pump, stock);
  const check = (order) => w.priya("PUT", `/api/work-orders/${order}/readiness/parts_kitted`, { applies: true });
  if (sourceCheck) await check(standby);
  await check(pump);
  let applied = sourceCheck;
  const toggle = () => w.priya("PUT", `/api/work-orders/${standby}/readiness/parts_kitted`, { applies: (applied = !applied) });
  return { u, standby, pump, part: pid, check, toggle, placement, site: w.site };
}
export async function held(w, p) {
  const q = async (id) => (await w.priya("GET", `/api/work-orders/${id}/part-reservations`)).reservations.reduce((s, r) => s + Number(r.reserved), 0);
  const [standby, pump, part] = await Promise.all([q(p.standby), q(p.pump), w.priya("GET", `/api/sites/${w.site}/parts/${p.part}`)]);
  const s = part.part ?? part; return { standby, pump, on_hand: Number(s.totals.on_hand), available: Number(s.totals.available) };
}
