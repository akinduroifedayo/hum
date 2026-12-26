// Synthetic state through Hum's own signed-in API. Prints ids only.
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const password = readFileSync(process.env.HUM_FIXTURE_FILE, "utf8").match(/const password = "(.*)"/)[1];
export async function person(api, name) {
  const post = async (path, body, cookie) => {
    const r = await fetch(api + path, { method: "POST", headers: { "content-type": "application/json", origin: api, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
    return r;
  };
  const r = await post("/api/auth/sign-in", { email: `${name}@example.test`, password, client: "web", device_id: randomUUID() });
  if (!r.ok) throw new Error(`sign-in ${name} ${r.status} ${await r.text()}`);
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const call = async (method, path, body, allow = false) => {
    const res = await fetch(api + path, { method, headers: { "content-type": "application/json", origin: api, cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await res.text();
    if (!res.ok && !allow) throw new Error(`${name} ${method} ${path} ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };
  return { get: (p, a) => call("GET", p, undefined, a), post: (p, b, a) => call("POST", p, b, a), patch: (p, b) => call("PATCH", p, b), put: (p, b) => call("PUT", p, b) };
}
const pick = (v) => (v.id ? v : Object.values(v).find((x) => x && typeof x === "object" && x.id));
export async function seedPart(api) {
  const priya = await person(api, "priya.nair");
  const luis = await person(api, "luis.ortega");
  const session = await priya.get("/api/session");
  const site = session.sites[0].id;
  const store = pick(await luis.post(`/api/sites/${site}/storerooms`, { name: `Verification storeroom ${randomUUID().slice(0, 4)}` }));
  const bin = await luis.post(`/api/sites/${site}/storerooms/${store.id}/bins`, { name: "V1" });
  const part = await luis.post(`/api/sites/${site}/parts`, { name: "Verification seal", stock_unit: "each" });
  const partId = pick(part).id;
  const binId = pick(bin).id;
  const placed = await luis.post(`/api/sites/${site}/parts/${partId}/bins`, { bin_id: binId });
  const ob = await luis.post(`/api/sites/${site}/parts/opening-balances`, { source: "person", rows: [{ source_ref: randomUUID(), part_id: partId, bin_id: binId, quantity: 100, unit_cost: 17 }] }, true);
  return { site, partId, placed, ob, priya, luis };
}
export async function seedOrder(priya, { site, partBin, title, asset, cost }) {
  const made = await priya.post(`/api/sites/${site}/work-orders`, { asset_id: asset, location_id: null, title, work_type: "corrective", sub_type_id: null, description: null, estimated_hours: null, urgency: "normal" });
  const id = made.work_order.id;
  await priya.patch(`/api/work-orders/${id}`, { estimated_cost: cost });
  await priya.put(`/api/work-orders/${id}/readiness/parts_kitted`, { applies: true });
  await priya.post(`/api/work-orders/${id}/part-reservations`, { kind: "reserve_part", reservation_id: randomUUID(), part_bin_id: partBin, quantity: 2 });
  const suggestion = await priya.get(`/api/work-orders/${id}/estimated-cost-suggestion`);
  return { id, code: made.work_order.code, title, suggestion };
}
